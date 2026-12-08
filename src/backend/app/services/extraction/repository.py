"""SQL Server persistence for task extraction and assignment."""

import logging
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Optional

import pandas as pd

from ...schemas.task import (
    ExtractedTask,
    ExtractedTaskResponse,
    TaskResponse,
)

# from ..database_services import DatabaseServices

logger = logging.getLogger(__name__)


@dataclass
class ProjectInfo:
    id: int
    name: str
    server_id: str
    platform: str


class ExtractionError(Exception):
    """An integration failure with a client-safe HTTP message."""

    def __init__(
        self, status_code: int, detail: str, retry_after: Optional[int] = None
    ):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after


class ExtractionRepository:
    _TEMP_EXTRACTED_TASK_UPDATE_COLUMNS = {
        "title": "[title]",
        "description": "[description]",
        "due_date": "[due_date]",
        "user_id": "[user_id]",
        "sprint_id": "[sprint_id]",
        "purpose_id": "[purpose_id]",
    }

    def __init__(self, connection_factory=None):
        # self.database_services = DatabaseServices()
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ...database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise ExtractionError(503, "Database is unavailable for task extraction.")
        try:
            yield conn
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    # def accept_extracted_task(
    #     self, conn, task_id: int, user_id: Optional[int] = None
    # ) -> bool:
    #     """Confirm candidate task acceptance (Round 2 review), changing status to 'to-do'."""
    #     cursor = conn.cursor()
    #     filters = {"id": task_id, "status": "pending-accept"}
    #     if user_id:
    #         filters["user_id"] = user_id
    #     updated = self.database_services.tasks.update_task_record(
    #         cursor, None, {"status": "to-do"}, filters=filters
    #     )

    #     if not updated:
    #         cursor.execute(
    #             "SELECT [user_id], [status] FROM [Task] WHERE [id] = ?", task_id
    #         )
    #         row = cursor.fetchone()
    #         if not row:
    #             raise ExtractionError(404, f"Task ID = {task_id} not found.")

    #         task_owner_id, task_status = row[0], row[1]
    #         if user_id and task_owner_id != user_id:
    #             raise ExtractionError(
    #                 403,
    #                 f"User (User ID = {user_id}) does not have permission to accept Task ID = {task_id} "
    #                 f"(this task is assigned to User ID = {task_owner_id}).",
    #             )

    #         if task_status == "to-do":
    #             return True
    #         raise ExtractionError(
    #             400,
    #             f"Task ID = {task_id} is currently in '{task_status}' status and cannot be accepted again.",
    #         )

    #     return True

    @staticmethod
    def update_temp_extracted_task_record(
        cursor,
        updates: dict[str, Any],
        *,
        task_id: Optional[int] = None,
        user_id: Optional[int] = None,
    ) -> bool:
        unknown_fields = (
            updates.keys()
            - ExtractionRepository._TEMP_EXTRACTED_TASK_UPDATE_COLUMNS.keys()
        )
        if unknown_fields:
            raise ValueError(
                "Unsupported Temp_Extracted_Task update fields: "
                f"{sorted(unknown_fields)}"
            )
        if (task_id is None) == (user_id is None):
            raise ValueError("Provide exactly one extracted-task selector.")
        if not updates:
            return False

        fields = list(updates)
        set_clause = ", ".join(
            f"{ExtractionRepository._TEMP_EXTRACTED_TASK_UPDATE_COLUMNS[field]} = ?"
            for field in fields
        )
        selector_column = "[id]" if task_id is not None else "[user_id]"
        selector_value = task_id if task_id is not None else user_id
        cursor.execute(
            f"UPDATE [Temp_Extracted_Task] SET {set_clause} "
            f"WHERE {selector_column} = ?",
            *(updates[field] for field in fields),
            selector_value,
        )
        return cursor.rowcount != 0

    def save_extracted_task(self, task: ExtractedTask, project_id: int) -> None:
        try:
            with self.connection() as conn:
                purpose_id = None
                sprint_id = None
                cursor = conn.cursor()

                task.purpose = self.normalize_optional(task.purpose)
                task.sprint = self.normalize_optional(task.sprint)
                task.user_id = self.normalize_optional(task.user_id)

                if task.purpose:
                    cursor.execute(
                        "SELECT id FROM Purpose WHERE project_id = ? AND description = ?",
                        (project_id, task.purpose),
                    )
                    purpose_row = cursor.fetchone()
                    if purpose_row is None:
                        raise ValueError(
                            f"Purpose '{task.purpose}' not found for project_id {project_id}"
                        )
                    purpose_id = purpose_row[0]
                if task.sprint:
                    cursor.execute(
                        "SELECT id FROM Sprint WHERE project_id = ? AND name = ?",
                        (project_id, task.sprint),
                    )
                    sprint_row = cursor.fetchone()
                    if sprint_row is None:
                        raise ValueError(
                            f"Sprint '{task.sprint}' not found for project_id {project_id}"
                        )
                    sprint_id = sprint_row[0]
                if task.user_id:
                    cursor.execute(
                        "SELECT user_id FROM Project_Member "
                        "WHERE project_id = ? AND messaging_account_id = ?",
                        (project_id, task.user_id),
                    )
                    user_row = cursor.fetchone()
                    if user_row is None:
                        logger.warning(
                            "User with messaging_account_id '%s' not found in "
                            "project_id %s. Task will be saved without user assignment.",
                            task.user_id,
                            project_id,
                        )
                        user_id = None
                    else:
                        user_id = user_row[0]
                else:
                    user_id = None

                task.assigned_time = None
                if isinstance(task.due_date, str):
                    due_date_str = task.due_date.strip()
                    if due_date_str:
                        try:
                            task.due_date = datetime.fromisoformat(due_date_str)
                        except ValueError:
                            logger.warning(
                                "Invalid due_date format '%s', saving as None.",
                                due_date_str,
                            )
                            task.due_date = None
                    else:
                        task.due_date = None

                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    INSERT INTO Temp_Extracted_Task
                    (title, project_id, description, assigned_time, due_date, user_id, sprint_id, purpose_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    SELECT CAST(SCOPE_IDENTITY() AS INT);
                    """,
                    (
                        task.title,
                        project_id,
                        task.description,
                        task.assigned_time,
                        task.due_date,
                        user_id,
                        sprint_id,
                        purpose_id,
                    ),
                )
                task_id = cursor.fetchone()[0]
                conn.commit()

            self.save_extracted_task_resource(task_id, task.attachments)
        except Exception as exc:
            logger.error("Error saving extracted tasks: %s", exc)

    def normalize_optional(self, value):
        if value is None:
            return None

        if isinstance(value, str):
            value = value.strip()

            if value.lower() in ("null", "none", ""):
                return None

        return value

    def save_extracted_task_resource(
        self, task_id: int, resource_url: list[str]
    ) -> None:
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                for url in resource_url:
                    cursor.execute(
                        "INSERT INTO Temp_Extracted_Task_Resource "
                        "(extracted_task_id, url) VALUES (?, ?)",
                        (task_id, url),
                    )
                conn.commit()
        except Exception as exc:
            logger.error(
                "Error saving extracted task resources for task_id %s: %s",
                task_id,
                exc,
            )

    def get_extracted_tasks(self, project_id: int):
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT id, title, project_id, description, due_date, user_id, sprint_id, purpose_id
                    FROM Temp_Extracted_Task
                    WHERE project_id = ?
                    """,
                    (project_id,),
                )
                tasks = [
                    {
                        "id": row[0],
                        "title": row[1],
                        "project_id": row[2],
                        "description": row[3],
                        "due_date": row[4],
                        "user_id": row[5],
                        "sprint_id": row[6],
                        "purpose_id": row[7],
                    }
                    for row in cursor.fetchall()
                ]

                for task in tasks:
                    cursor.execute(
                        "SELECT url FROM Temp_Extracted_Task_Resource "
                        "WHERE extracted_task_id = ?",
                        (task["id"],),
                    )
                    task["attachments"] = [row[0] for row in cursor.fetchall()]
                return tasks
        except Exception as exc:
            logger.error(
                "Error retrieving extracted tasks for project_id %s: %s",
                project_id,
                exc,
            )
            return None

    def delete_extracted_task(self, task_id: int) -> bool:
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "DELETE FROM Temp_Extracted_Task WHERE id = ?",
                    (task_id,),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        "No extracted task found with id %s to delete. No changes made.",
                        task_id,
                    )
                    return False
                conn.commit()
                return True
        except Exception as exc:
            logger.error("Error deleting extracted task with id %s: %s", task_id, exc)
            return False

    def delete_extracted_task_resource(self, task_id: int) -> bool:
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "DELETE FROM Temp_Extracted_Task_Resource "
                    "WHERE extracted_task_id = ?",
                    (task_id,),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        "No extracted task resources found for task_id %s to delete. "
                        "No changes made.",
                        task_id,
                    )
                    return False
                conn.commit()
                return True
        except Exception as exc:
            logger.error(
                "Error deleting extracted task resources for task_id %s: %s",
                task_id,
                exc,
            )
            return False

    def get_extracted_task(self, task_id: int):
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT title, description, assigned_time, due_date, user_id, project_id, sprint_id, purpose_id
                    FROM Temp_Extracted_Task
                    WHERE id = ?
                    """,
                    (task_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info("No extracted task found with id: %s", task_id)
                    return None

                cursor.execute(
                    "SELECT url FROM Temp_Extracted_Task_Resource "
                    "WHERE extracted_task_id = ?",
                    (task_id,),
                )
                attachments = [resource[0] for resource in cursor.fetchall()]
                assigned_time = row[2].isoformat() if row[2] else None
                due_date = row[3].isoformat() if row[3] else None
                return TaskResponse(
                    title=row[0],
                    description=row[1],
                    assigned_time=assigned_time,
                    due_date=due_date,
                    user_id=row[4],
                    project_id=row[5],
                    sprint_id=row[6],
                    purpose_id=row[7],
                    attachments=attachments,
                    personal=False,
                    id=task_id,
                    status="",
                    parent_task_id=None,
                    review=None,
                    is_rework=False,
                )
        except Exception as exc:
            logger.error("Error retrieving extracted task with id %s: %s", task_id, exc)
            return None

    def edit_extracted_task(self, task: ExtractedTaskResponse) -> bool:
        try:
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)
            if task.sprint_id == 0:
                task.sprint_id = None
            if task.purpose_id == 0:
                task.purpose_id = None

            with self.connection() as conn:
                cursor = conn.cursor()
                updated = self.update_temp_extracted_task_record(
                    cursor,
                    {
                        "title": task.title,
                        "description": task.description,
                        "due_date": task.due_date,
                        "user_id": task.user_id,
                        "sprint_id": task.sprint_id,
                        "purpose_id": task.purpose_id,
                    },
                    task_id=task.id,
                )
                if not updated:
                    logger.warning(
                        "No extracted task found with id %s to edit. No changes made.",
                        task.id,
                    )
                    return False

                # Resources live in their own table, so the edit replaces the
                # whole list on the same cursor: the task fields and the
                # attachments commit together or not at all. An empty list is a
                # real value (every link removed), so the delete is not skipped.
                cursor.execute(
                    "DELETE FROM Temp_Extracted_Task_Resource "
                    "WHERE extracted_task_id = ?",
                    (task.id,),
                )
                for url in task.attachments:
                    cursor.execute(
                        "INSERT INTO Temp_Extracted_Task_Resource "
                        "(extracted_task_id, url) VALUES (?, ?)",
                        (task.id, url),
                    )

                conn.commit()
                return True
        except Exception as exc:
            logger.error("Error editing extracted task with id %s: %s", task.id, exc)
            return False

    # def get_project_tasks(
    #     self, conn, project_id: int, status: Optional[str] = None
    # ) -> List[Dict[str, Any]]:
    #     """Query project tasks with resources and assignee details."""
    #     cursor = conn.cursor()
    #     query = """
    #         SELECT t.[id], t.[description], t.[assigned_time], t.[due_date],
    #                t.[complete_time], t.[status], t.[personal], t.[parent_task_id],
    #                t.[user_id], u.[user_name], u.[fullname]
    #         FROM [Task] t
    #         LEFT JOIN [User] u ON t.[user_id] = u.[id]
    #         WHERE t.[project_id] = ?
    #     """
    #     params = [project_id]
    #     if status:
    #         query += " AND t.[status] = ?"
    #         params.append(status)

    #     query += " ORDER BY t.[id] DESC"
    #     cursor.execute(query, params)

    #     tasks = []
    #     for r in cursor.fetchall():
    #         tid = r[0]
    #         full_desc = r[1] or ""
    #         parts = full_desc.split("\n\n", 1)
    #         title = parts[0]
    #         desc = parts[1] if len(parts) > 1 else ""

    #         cursor.execute("SELECT [link] FROM [Resource] WHERE [task_id] = ?", tid)
    #         resources = [res[0] for res in cursor.fetchall()]

    #         tasks.append(
    #             {
    #                 "id": f"TASK-{tid}",
    #                 "task_id": tid,
    #                 "project_id": project_id,
    #                 "title": title,
    #                 "description": desc,
    #                 "user_id": r[8],
    #                 "user_name": r[9],
    #                 "fullname": r[10],
    #                 "status": r[5],
    #                 "due_date": r[3].strftime("%Y-%m-%d") if r[3] else None,
    #                 "assigned_time": r[2].isoformat() if r[2] else None,
    #                 "complete_time": r[4].isoformat() if r[4] else None,
    #                 "is_personal": bool(r[6]),
    #                 "parent_task_id": r[7],
    #                 "resources": resources,
    #             }
    #         )

    #     return tasks
