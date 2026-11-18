"""SQL Server persistence for task extraction and assignment."""

import logging
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Union

from ..database.schema import ExtractedTaskItem

logger = logging.getLogger(__name__)


class ExtractionError(Exception):
    def __init__(
        self, status_code: int, detail: str, retry_after: Optional[int] = None
    ):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after


@dataclass
class ProjectInfo:
    id: int
    name: str
    server_id: str
    platform: str


class ExtractionRepository:
    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ..database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise ExtractionError(503, "Database is unavailable for task extraction.")
        try:
            yield conn
        finally:
            conn.close()

    def get_project_by_channel(self, conn, channel_id: str) -> ProjectInfo:
        """Resolve channel_id (server_id) to the linked project."""
        cursor = conn.cursor()
        row = cursor.execute(
            """SELECT id, name, server_id, platform
            FROM [Project] WHERE server_id = ?""",
            str(channel_id).strip(),
        ).fetchone()
        if not row:
            raise ExtractionError(
                404, f"Channel or linked project not found for channel {channel_id}."
            )
        return ProjectInfo(id=row[0], name=row[1], server_id=row[2], platform=row[3])

    def get_project_members(self, conn, project_id: int) -> List[Dict[str, Any]]:
        """Fetch project member roster for assignment resolution."""
        cursor = conn.cursor()
        cursor.execute(
            """SELECT u.[id], u.[user_name], u.[fullname], pm.[messaging_account_id], pm.[role_id]
            FROM [Project_Member] pm
            JOIN [User] u ON pm.[user_id] = u.[id]
            WHERE pm.[project_id] = ?""",
            project_id,
        )
        return [
            {
                "user_id": row[0],
                "user_name": row[1],
                "fullname": row[2],
                "messaging_account_id": row[3],
                "role_id": row[4],
            }
            for row in cursor.fetchall()
        ]

    def get_project_purpose_descriptions(
        self, conn, project_id: int
    ) -> List[Dict[str, Any]]:
        """Fetch project purposes."""
        cursor = conn.cursor()
        cursor.execute(
            """SELECT [id], [name], [description]
            FROM [Purpose] WHERE [project_id] = ?""",
            project_id,
        )
        return [
            {"id": r[0], "name": r[1], "description": r[2]} for r in cursor.fetchall()
        ]

    def get_messages(
        self, conn, server_id: str, limit: int = 1000
    ) -> List[Dict[str, Any]]:
        """Fetch recent messages for a Telegram channel."""
        cursor = conn.cursor()
        cursor.execute(
            """SELECT TOP (?) [id], [sender_id], [content], [timestamp]
            FROM [Telegram_Message]
            WHERE [chat_id] = ?
            ORDER BY [id] DESC""",
            limit,
            server_id,
        )
        messages = []
        for r in cursor.fetchall():
            messages.append(
                {
                    "id": str(r[0]),
                    "sender_id": str(r[1]) if r[1] is not None else None,
                    "content": r[2] or "",
                    "timestamp": str(r[3]) if r[3] is not None else None,
                }
            )
        messages.reverse()
        return messages

    def save_extracted_tasks(
        self,
        conn,
        project_id: int,
        tasks: List[Union[ExtractedTaskItem, Dict[str, Any]]],
        default_status: str = "pending-accept",
    ) -> List[Dict[str, Any]]:
        """Save a batch of approved candidate tasks into [Task] and [Resource]."""
        if not tasks:
            return []

        cursor = conn.cursor()
        cursor.execute("SELECT [id] FROM [Project] WHERE [id] = ?", project_id)
        if not cursor.fetchone():
            raise ExtractionError(404, f"Dự án với ID = {project_id} không tồn tại.")

        created_tasks = []
        for item in tasks:
            task_data = (
                item.model_dump() if isinstance(item, ExtractedTaskItem) else dict(item)
            )

            title = str(task_data.get("title", "")).strip()
            desc = str(task_data.get("description", "")).strip()
            if not title:
                raise ExtractionError(400, "Tiêu đề công việc không được để trống.")

            full_description = f"{title}\n\n{desc}" if desc else title

            target_user_id = task_data.get("user_id")
            if not target_user_id and task_data.get("user_name"):
                cursor.execute(
                    "SELECT [id] FROM [User] WHERE [user_name] = ?",
                    task_data["user_name"],
                )
                user_row = cursor.fetchone()
                if user_row:
                    target_user_id = user_row[0]

            if not target_user_id:
                raise ExtractionError(
                    400, f"Không xác định được người nhận việc cho task '{title}'."
                )

            raw_due = task_data.get("due_date")
            if raw_due:
                try:
                    due_date = datetime.strptime(str(raw_due)[:10], "%Y-%m-%d")
                except Exception:
                    due_date = datetime.now() + timedelta(days=3)
            else:
                due_date = datetime.now() + timedelta(days=3)

            cursor.execute(
                """
                SET NOCOUNT ON;
                DECLARE @out TABLE (id INT);
                INSERT INTO [Task] (
                    [description], [assigned_time], [due_date], 
                    [status], [personal], [user_id], [project_id]
                )
                OUTPUT INSERTED.id INTO @out
                VALUES (?, GETDATE(), ?, ?, 0, ?, ?);
                SELECT id FROM @out;
                """,
                full_description,
                due_date,
                default_status,
                target_user_id,
                project_id,
            )
            inserted_row = cursor.fetchone()
            task_id = int(inserted_row[0]) if inserted_row and inserted_row[0] else None

            resources = task_data.get("resources") or []
            if task_id and resources:
                for link in resources:
                    if link and isinstance(link, str) and link.strip():
                        cursor.execute(
                            "INSERT INTO [Resource] ([link], [task_id]) VALUES (?, ?)",
                            link.strip(),
                            task_id,
                        )

            created_tasks.append(
                {
                    "id": f"TASK-{task_id}",
                    "task_id": task_id,
                    "project_id": project_id,
                    "title": title,
                    "description": desc,
                    "user_id": target_user_id,
                    "status": default_status,
                    "due_date": due_date.strftime("%Y-%m-%d"),
                    "resources": resources,
                }
            )

        return created_tasks

    def accept_extracted_task(
        self, conn, task_id: int, user_id: Optional[int] = None
    ) -> bool:
        """Confirm candidate task acceptance (Round 2 review), changing status to 'to-do'."""
        cursor = conn.cursor()
        if user_id:
            cursor.execute(
                """UPDATE [Task]
                SET [status] = 'to-do'
                WHERE [id] = ? AND [user_id] = ? AND [status] = 'pending-accept'""",
                task_id,
                user_id,
            )
        else:
            cursor.execute(
                """UPDATE [Task]
                SET [status] = 'to-do'
                WHERE [id] = ? AND [status] = 'pending-accept'""",
                task_id,
            )

        if cursor.rowcount == 0:
            cursor.execute(
                "SELECT [user_id], [status] FROM [Task] WHERE [id] = ?", task_id
            )
            row = cursor.fetchone()
            if not row:
                raise ExtractionError(404, f"Không tìm thấy Task ID = {task_id}.")

            task_owner_id, task_status = row[0], row[1]
            if user_id and task_owner_id != user_id:
                raise ExtractionError(
                    403,
                    f"Người dùng (User ID = {user_id}) không có quyền chấp nhận Task ID = {task_id} "
                    f"(Công việc này được giao cho User ID = {task_owner_id}).",
                )

            if task_status == "to-do":
                return True
            raise ExtractionError(
                400,
                f"Task ID = {task_id} đang ở trạng thái '{task_status}', không thể chấp nhận lại.",
            )

        return True

    def get_project_tasks(
        self, conn, project_id: int, status: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """Query project tasks with resources and assignee details."""
        cursor = conn.cursor()
        query = """
            SELECT t.[id], t.[description], t.[assigned_time], t.[due_date], 
                   t.[complete_time], t.[status], t.[personal], t.[parent_task_id], 
                   t.[user_id], u.[user_name], u.[fullname]
            FROM [Task] t
            LEFT JOIN [User] u ON t.[user_id] = u.[id]
            WHERE t.[project_id] = ?
        """
        params = [project_id]
        if status:
            query += " AND t.[status] = ?"
            params.append(status)

        query += " ORDER BY t.[id] DESC"
        cursor.execute(query, params)

        tasks = []
        for r in cursor.fetchall():
            tid = r[0]
            full_desc = r[1] or ""
            parts = full_desc.split("\n\n", 1)
            title = parts[0]
            desc = parts[1] if len(parts) > 1 else ""

            cursor.execute("SELECT [link] FROM [Resource] WHERE [task_id] = ?", tid)
            resources = [res[0] for res in cursor.fetchall()]

            tasks.append(
                {
                    "id": f"TASK-{tid}",
                    "task_id": tid,
                    "project_id": project_id,
                    "title": title,
                    "description": desc,
                    "user_id": r[8],
                    "user_name": r[9],
                    "fullname": r[10],
                    "status": r[5],
                    "due_date": r[3].strftime("%Y-%m-%d") if r[3] else None,
                    "assigned_time": r[2].isoformat() if r[2] else None,
                    "complete_time": r[4].isoformat() if r[4] else None,
                    "is_personal": bool(r[6]),
                    "parent_task_id": r[7],
                    "resources": resources,
                }
            )

        return tasks
