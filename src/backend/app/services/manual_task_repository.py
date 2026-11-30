"""SQL Server persistence for manual task assignment (UC 2.7)."""

import logging
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Union

from ..schemas.manual_tasks import (
    ManualTaskCreate,
    ManualTaskResponse,
    ManualTaskUpdate,
    ResourceCreate,
    TaskResource,
)
from .backblaze_services import upload_stream_to_backblaze
from .manual_task_services import ManualTaskBackend, ManualTaskError

logger = logging.getLogger(__name__)


def to_utc_datetime(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )


class DatabaseManualTaskBackend(ManualTaskBackend):
    """Database persistence implementation for ManualTaskBackend."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self, transactional: bool = False):
        factory = self.connection_factory
        if factory is None:
            from ..database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise ManualTaskError(
                503, "Database is unavailable for manual task assignment."
            )
        try:
            if transactional:
                conn.autocommit = False
            yield conn
            if transactional:
                conn.commit()
        except Exception:
            if transactional:
                conn.rollback()
            raise
        finally:
            conn.close()

    def create(
        self,
        project_id: int,
        request: ManualTaskCreate,
        files: Optional[list] = None,
        actor_user_id: Optional[int] = None,
    ) -> Union[ManualTaskResponse, dict]:
        with self.connection(transactional=True) as conn:
            cursor = conn.cursor()

            # 1. Verify project exists
            cursor.execute("SELECT [id] FROM [Project] WHERE [id] = ?", project_id)
            if not cursor.fetchone():
                raise ManualTaskError(404, f"Project with ID {project_id} not found.")

            # 2. Verify assignee user exists
            cursor.execute("SELECT [id] FROM [User] WHERE [id] = ?", request.user_id)
            if not cursor.fetchone():
                raise ManualTaskError(400, f"User with ID {request.user_id} not found.")

            cursor.execute(
                "SELECT 1 FROM [Project_Member] WHERE [project_id] = ? AND [user_id] = ?",
                project_id,
                request.user_id,
            )
            if not cursor.fetchone():
                raise ManualTaskError(400, "Assignee must belong to the project.")

            # 3. Verify parent task if provided
            if request.parent_task_id is not None:
                cursor.execute(
                    """
                    SELECT [id], [project_id], [status], [personal]
                    FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                    WHERE [id] = ?
                    """,
                    request.parent_task_id,
                )
                parent_row = cursor.fetchone()
                if not parent_row or parent_row[1] != project_id:
                    raise ManualTaskError(
                        400, "Parent task not found or belongs to another project."
                    )
                if request.is_rework:
                    if bool(parent_row[3]):
                        raise ManualTaskError(409, "A rework task must have a project parent task.")
                    if actor_user_id is None:
                        raise ManualTaskError(403, "Only project managers can create rework tasks.")
                    cursor.execute(
                        """
                        SELECT r.[name]
                        FROM [Project_Member] pm
                        JOIN [Role] r ON r.[id] = pm.[role_id]
                        WHERE pm.[project_id] = ? AND pm.[user_id] = ?
                        """,
                        project_id,
                        actor_user_id,
                    )
                    role_row = cursor.fetchone()
                    if not role_row or str(role_row[0]).lower() != "manager":
                        raise ManualTaskError(403, "Only project managers can create rework tasks.")
                    if parent_row[2] != "in-review":
                        raise ManualTaskError(
                            409, "Parent task must be in review to request rework."
                        )
                    cursor.execute(
                        """
                        SELECT 1
                        FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                        WHERE [parent_task_id] = ? AND [status] <> 'done'
                        """,
                        request.parent_task_id,
                    )
                    if cursor.fetchone():
                        raise ManualTaskError(
                            409, "Parent task already has an open rework task."
                        )

            # 4. Verify sprint if provided
            if request.sprint_id is not None:
                cursor.execute(
                    "SELECT [id], [project_id] FROM [Sprint] WHERE [id] = ?",
                    request.sprint_id,
                )
                sprint_row = cursor.fetchone()
                if not sprint_row or sprint_row[1] != project_id:
                    raise ManualTaskError(
                        400, "Sprint not found or belongs to another project."
                    )

            # 5. Verify purpose if provided
            if request.purpose_id is not None:
                cursor.execute(
                    "SELECT [id], [project_id] FROM [Purpose] WHERE [id] = ?",
                    request.purpose_id,
                )
                purpose_row = cursor.fetchone()
                if not purpose_row or purpose_row[1] != project_id:
                    raise ManualTaskError(
                        400, "Purpose not found or belongs to another project."
                    )

            due_utc = request.due_date.astimezone(timezone.utc).replace(tzinfo=None)
            task_title = (request.title or request.description.strip().splitlines()[0])[:100]
            personal_bit = 1 if request.personal else 0
            # An assigned task waits for the member to accept it (UC 2.7); that status is also
            # what the notification trigger watches for. A personal task or rework task starts directly in to-do.
            task_status = "to-do" if (request.personal or request.is_rework) else "pending-accept"

            # Insert task with output table
            cursor.execute(
                """
                SET NOCOUNT ON;
                DECLARE @out TABLE (id INT, assigned_time DATETIME);
                INSERT INTO [Task] ([title],
                    [description], [assigned_time], [due_date], 
                    [status], [personal], [user_id], [project_id],
                    [parent_task_id], [sprint_id], [purpose_id]
                )
                OUTPUT INSERTED.id, INSERTED.assigned_time INTO @out
                VALUES (?, ?, GETDATE(), ?, ?, ?, ?, ?, ?, ?, ?);
                SELECT id, assigned_time FROM @out;
                """,
                task_title,
                request.description,
                due_utc,
                task_status,
                personal_bit,
                request.user_id,
                project_id,
                request.parent_task_id,
                request.sprint_id,
                request.purpose_id,
            )
            inserted = cursor.fetchone()
            if not inserted:
                raise ManualTaskError(500, "Failed to insert task.")

            task_id = int(inserted[0])
            assigned_time = to_utc_datetime(inserted[1])

            if request.is_rework:
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    DECLARE @updated TABLE ([id] INT);
                    UPDATE [Task]
                    SET [status] = 'rework-requested'
                    OUTPUT INSERTED.[id] INTO @updated
                    WHERE [id] = ? AND [status] = 'in-review';
                    SELECT [id] FROM @updated;
                    """,
                    request.parent_task_id,
                )
                if not cursor.fetchone():
                    raise ManualTaskError(
                        409, "Parent task is no longer in review."
                    )

            # Insert web links if provided
            task_resources = []
            for link in request.resources:
                if link and link.strip():
                    cursor.execute(
                        """
                        SET NOCOUNT ON;
                        DECLARE @r TABLE (id INT);
                        INSERT INTO [Resource] ([url], [task_id])
                        OUTPUT INSERTED.id INTO @r
                        VALUES (?, ?);
                        SELECT id FROM @r;
                        """,
                        link.strip(),
                        task_id,
                    )
                    r_row = cursor.fetchone()
                    if r_row:
                        task_resources.append(
                            {
                                "id": int(r_row[0]),
                                "task_id": task_id,
                                "link": link.strip(),
                            }
                        )

            # Stream binary files to Backblaze B2 if provided
            for upload in files or []:
                if not getattr(upload, "filename", None):
                    continue
                try:
                    download_url = upload_stream_to_backblaze(
                        upload.file, upload.filename, getattr(upload, "content_type", None)
                    )
                except Exception as exc:
                    raise ManualTaskError(
                        502, f"Failed to upload file '{upload.filename}' to storage."
                    ) from exc
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    DECLARE @r TABLE (id INT);
                    INSERT INTO [Resource] ([url], [task_id])
                    OUTPUT INSERTED.id INTO @r
                    VALUES (?, ?);
                    SELECT id FROM @r;
                    """,
                    download_url,
                    task_id,
                )
                r_row = cursor.fetchone()
                if r_row:
                    task_resources.append(
                        {
                            "id": int(r_row[0]),
                            "task_id": task_id,
                            "link": download_url,
                        }
                    )

            return {
                "id": task_id,
                "project_id": project_id,
                "title": task_title,
                "description": request.description,
                "assigned_time": assigned_time.isoformat() if assigned_time else None,
                "due_date": request.due_date.isoformat(),
                "user_id": request.user_id,
                "status": task_status,
                "personal": bool(personal_bit),
                "parent_task_id": request.parent_task_id,
                "sprint_id": request.sprint_id,
                "purpose_id": request.purpose_id,
                "resources": task_resources,
                "review": None,
            }

    def update(
        self, task_id: int, request: ManualTaskUpdate
    ) -> Union[ManualTaskResponse, dict]:
        with self.connection(transactional=True) as conn:
            cursor = conn.cursor()

            cursor.execute(
                """SELECT [id], [project_id], [title], [description], [assigned_time],
                          [due_date], [user_id], [status], [personal], [parent_task_id],
                          [sprint_id], [purpose_id], [review]
                   FROM [Task] WITH (UPDLOCK, HOLDLOCK) WHERE [id] = ?""",
                task_id,
            )
            row = cursor.fetchone()
            if not row:
                raise ManualTaskError(404, f"Task with ID {task_id} not found.")

            project_id = row[1]
            updates = request.model_dump(exclude_unset=True)
            if not updates:
                raise ManualTaskError(
                    400, "At least one field must be provided to update."
                )

            # Validate relationships
            if "user_id" in updates and updates["user_id"] is not None:
                cursor.execute(
                    "SELECT [id] FROM [User] WHERE [id] = ?", updates["user_id"]
                )
                if not cursor.fetchone():
                    raise ManualTaskError(
                        400, f"User with ID {updates['user_id']} not found."
                    )

            if "parent_task_id" in updates and updates["parent_task_id"] is not None:
                if updates["parent_task_id"] == task_id:
                    raise ManualTaskError(400, "A task cannot be its own parent.")
                cursor.execute(
                    "SELECT [id], [project_id] FROM [Task] WHERE [id] = ?",
                    updates["parent_task_id"],
                )
                p_row = cursor.fetchone()
                if not p_row or p_row[1] != project_id:
                    raise ManualTaskError(
                        400, "Parent task not found or belongs to another project."
                    )

            if "sprint_id" in updates and updates["sprint_id"] is not None:
                cursor.execute(
                    "SELECT [id], [project_id] FROM [Sprint] WHERE [id] = ?",
                    updates["sprint_id"],
                )
                s_row = cursor.fetchone()
                if not s_row or s_row[1] != project_id:
                    raise ManualTaskError(
                        400, "Sprint not found or belongs to another project."
                    )

            if "purpose_id" in updates and updates["purpose_id"] is not None:
                cursor.execute(
                    "SELECT [id], [project_id] FROM [Purpose] WHERE [id] = ?",
                    updates["purpose_id"],
                )
                pur_row = cursor.fetchone()
                if not pur_row or pur_row[1] != project_id:
                    raise ManualTaskError(
                        400, "Purpose not found or belongs to another project."
                    )

            columns = {
                "title": "[title]",
                "description": "[description]",
                "due_date": "[due_date]",
                "user_id": "[user_id]",
                "parent_task_id": "[parent_task_id]",
                "sprint_id": "[sprint_id]",
                "purpose_id": "[purpose_id]",
            }
            set_clauses = []
            params = []
            for field, value in updates.items():
                column = columns.get(field)
                if column is None:
                    continue
                if field == "due_date":
                    value = value.astimezone(timezone.utc).replace(tzinfo=None)
                set_clauses.append(f"{column} = ?")
                params.append(value)

            params.append(task_id)
            query = (
                f"UPDATE [Task] SET {', '.join(set_clauses)} "
                "WHERE [id] = ?"
            )
            cursor.execute(query, *params)

            # Re-read updated row
            cursor.execute(
                """SELECT [id], [project_id], [title], [description], [assigned_time],
                          [due_date], [user_id], [status], [personal], [parent_task_id],
                          [sprint_id], [purpose_id], [review]
                   FROM [Task] WHERE [id] = ?""",
                task_id,
            )
            updated = cursor.fetchone()
            if not updated:
                raise ManualTaskError(409, "Task changed while being updated.")
            assigned_time = to_utc_datetime(updated[4])
            due_date = to_utc_datetime(updated[5])

            cursor.execute(
                """SELECT [id], [url], [task_id] FROM [Resource] WHERE [task_id] = ?""",
                task_id,
            )
            task_resources = [
                {"id": int(r[0]), "link": r[1], "task_id": int(r[2])}
                for r in cursor.fetchall()
            ]

            return {
                "id": updated[0],
                "project_id": updated[1],
                "title": updated[2],
                "description": updated[3],
                "assigned_time": assigned_time.isoformat() if assigned_time else None,
                "due_date": due_date.isoformat() if due_date else None,
                "user_id": updated[6],
                "status": updated[7],
                "personal": bool(updated[8]),
                "parent_task_id": updated[9],
                "sprint_id": updated[10],
                "purpose_id": updated[11],
                "resources": task_resources,
                "review": updated[12],
            }

    def add_resource(
        self, task_id: int, request: ResourceCreate
    ) -> Union[TaskResource, dict]:
        with self.connection() as conn:
            cursor = conn.cursor()

            cursor.execute("SELECT [id] FROM [Task] WHERE [id] = ?", task_id)
            if not cursor.fetchone():
                raise ManualTaskError(404, f"Task with ID {task_id} not found.")

            cursor.execute(
                """
                SET NOCOUNT ON;
                DECLARE @out TABLE (id INT);
                INSERT INTO [Resource] ([url], [task_id])
                OUTPUT INSERTED.id INTO @out
                VALUES (?, ?);
                SELECT id FROM @out;
                """,
                request.link,
                task_id,
            )
            res_row = cursor.fetchone()
            if not res_row:
                raise ManualTaskError(500, "Failed to insert resource.")

            return {
                "id": int(res_row[0]),
                "task_id": task_id,
                "link": request.link,
            }

    def remove_resource(self, task_id: int, resource_id: int) -> None:
        with self.connection() as conn:
            cursor = conn.cursor()

            cursor.execute(
                "SELECT [id], [task_id] FROM [Resource] WHERE [id] = ?", resource_id
            )
            row = cursor.fetchone()
            if not row:
                raise ManualTaskError(404, f"Resource with ID {resource_id} not found.")
            if row[1] != task_id:
                raise ManualTaskError(404, "Resource does not belong to this task.")

            cursor.execute(
                "DELETE FROM [Resource] WHERE [id] = ? AND [task_id] = ?",
                resource_id,
                task_id,
            )

    def list_resources(self, task_id: int) -> list:
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [url], [task_id] FROM [Resource] WHERE [task_id] = ?", task_id
            )
            return [
                {"id": int(row[0]), "link": row[1], "task_id": int(row[2])}
                for row in cursor.fetchall()
            ]

    def task_context(self, task_id: int) -> Optional[Dict[str, Any]]:
        """The facts ManualTaskService needs to decide who may change this task."""
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """SELECT t.[project_id], t.[status], t.[personal], t.[user_id],
                          CASE WHEN EXISTS (
                              SELECT 1 FROM [Task] child WHERE child.[parent_task_id] = t.[id]
                          ) THEN 1 ELSE 0 END
                   FROM [Task] AS t WHERE t.[id] = ?""",
                task_id,
            )
            row = cursor.fetchone()
            if not row:
                return None
            return {
                "project_id": int(row[0]),
                "status": row[1],
                "personal": bool(row[2]),
                "user_id": int(row[3]) if row[3] is not None else None,
                "has_children": bool(row[4]),
            }

    def role_of(self, user_id: int, project_id: int) -> Optional[str]:
        """Reuse the project membership lookup the status workflow already relies on."""
        from .database_services import get_role

        return get_role(user_id, project_id)

    def delete_task(self, task_id: int, project_id: int) -> None:
        """Delete a project Manager's unaccepted official task."""
        self._delete_task(task_id, project_id, personal_owner_id=None)

    def delete_personal_task(
        self, task_id: int, project_id: int, owner_user_id: int
    ) -> None:
        """Delete an owner's personal task regardless of its status."""
        self._delete_task(task_id, project_id, personal_owner_id=owner_user_id)

    def _delete_task(
        self, task_id: int, project_id: int, personal_owner_id: Optional[int]
    ) -> None:
        with self.connection(transactional=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """SELECT [status], [personal], [user_id]
                   FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                   WHERE [id] = ? AND [project_id] = ?""",
                task_id,
                project_id,
            )
            row = cursor.fetchone()
            if not row:
                raise ManualTaskError(404, f"Task with ID {task_id} not found.")

            if personal_owner_id is None:
                if bool(row[1]):
                    raise ManualTaskError(409, "Personal tasks must be deleted by their owner.")
                if row[0] != "pending-accept":
                    raise ManualTaskError(
                        409, "This task is no longer waiting for acceptance."
                    )
            else:
                if not bool(row[1]) or int(row[2]) != personal_owner_id:
                    raise ManualTaskError(403, "You do not own this personal task.")

            cursor.execute(
                "SELECT 1 FROM [Task] WHERE [parent_task_id] = ?", task_id
            )
            if cursor.fetchone():
                raise ManualTaskError(409, "A task with child tasks cannot be deleted.")

            cursor.execute(
                """DELETE nu FROM [Notification_User] AS nu
                   INNER JOIN [Notification] AS n ON n.[id] = nu.[notification_id]
                   WHERE n.[task_id] = ?""",
                task_id,
            )
            cursor.execute("DELETE FROM [Notification] WHERE [task_id] = ?", task_id)
            cursor.execute("DELETE FROM [Feedback] WHERE [task_id] = ?", task_id)
            cursor.execute("DELETE FROM [Resource] WHERE [task_id] = ?", task_id)

            if personal_owner_id is None:
                delete_sql = """
                    DELETE FROM [Task]
                    OUTPUT DELETED.[id] INTO @deleted ([id])
                    WHERE [id] = ? AND [project_id] = ?
                      AND [personal] = 0 AND [status] = 'pending-accept';
                """
                delete_params = (task_id, project_id)
            else:
                delete_sql = """
                    DELETE FROM [Task]
                    OUTPUT DELETED.[id] INTO @deleted ([id])
                    WHERE [id] = ? AND [project_id] = ?
                      AND [personal] = 1 AND [user_id] = ?;
                """
                delete_params = (task_id, project_id, personal_owner_id)

            cursor.execute(
                f"""
                SET NOCOUNT ON;
                DECLARE @deleted TABLE ([id] INT);
                {delete_sql}
                SELECT [id] FROM @deleted;
                """,
                *delete_params,
            )
            if not cursor.fetchone():
                raise ManualTaskError(409, "Task changed while being deleted.")
