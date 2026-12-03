"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from contextlib import contextmanager
from datetime import timezone
from datetime import datetime
from typing import Any, Dict, Optional, Union
from ..storage.backblaze import BackblazeStorageBackend
from ...schemas.manual_tasks import (
    ManualTaskCreate, ManualTaskResponse, ManualTaskUpdate, ResourceCreate, TaskResource,
)
from ...schemas.task import (
    TaskResponse,
)
from ..projects.repository import ProjectRepository

logger = logging.getLogger(__name__)

class ManualTaskError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail

_TASK_UPDATE_COLUMNS = {
    "title": "[title]",
    "description": "[description]",
    "assigned_time": "[assigned_time]",
    "due_date": "[due_date]",
    "personal": "[personal]",
    "user_id": "[user_id]",
    "project_id": "[project_id]",
    "sprint_id": "[sprint_id]",
    "purpose_id": "[purpose_id]",
    "status": "[status]",
    "review": "[review]",
}
_TASK_FILTER_COLUMNS = {
    **_TASK_UPDATE_COLUMNS,
    "id": "[id]",
    "parent_task_id": "[parent_task_id]",
    "complete_time": "[complete_time]",
}


class ManualTaskRepository:
    """Database persistence for manual task operations and task workflows."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory


    def _open_connection(self):
        factory = self.connection_factory
        if factory is None:
            from ...database.database_connection import get_db_connection

            factory = get_db_connection
        return factory()

    @contextmanager
    def connection(self, transactional: bool = False):
        conn = self._open_connection()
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

            cursor.execute(
                "SELECT GETUTCDATE(), CAST(? AS DATETIME)",
                due_utc,
            )
            assignment_row = cursor.fetchone()
            if not assignment_row or assignment_row[0] is None:
                raise ManualTaskError(503, "Database is unavailable.")
            assigned_time, stored_due_date = assignment_row
            if stored_due_date < assigned_time:
                raise ManualTaskError(
                    422, "due_date must be on or after the task assignment time."
                )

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
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                SELECT id, assigned_time FROM @out;
                """,
                task_title,
                request.description,
                assigned_time,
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
            assigned_time = self.to_utc_datetime(inserted[1])

            if request.is_rework:
                parent_updated = self.update_task_record(
                    cursor,
                    None,
                    {"status": "rework-requested"},
                    filters={
                        "id": request.parent_task_id,
                        "status": "in-review",
                    },
                    capture_updated_id=True,
                )
                if not parent_updated:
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
                    download_url = BackblazeStorageBackend().upload_stream_to_backblaze(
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

            for field, value in updates.items():
                if field == "due_date":
                    updates[field] = value.astimezone(timezone.utc).replace(
                        tzinfo=None
                    )

            self.update_task_record(cursor, task_id, updates)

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
            assigned_time = self.to_utc_datetime(updated[4])
            due_date = self.to_utc_datetime(updated[5])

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
        return ProjectRepository().get_role(user_id, project_id)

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

    @staticmethod
    def update_task_record(
        cursor,
        task_id: Optional[int],
        updates: dict[str, Any],
        *,
        filters: Optional[dict[str, Any]] = None,
        set_completion_time: bool = False,
        capture_updated_id: bool = False,
    ) -> bool:
        """Apply allowlisted Task updates and filters using an existing cursor."""
        unknown_fields = updates.keys() - _TASK_UPDATE_COLUMNS.keys()
        if unknown_fields:
            raise ValueError(f"Unsupported Task update fields: {sorted(unknown_fields)}")
        if filters is None:
            if task_id is None:
                raise ValueError("A Task ID or explicit Task filters are required.")
            filters = {"id": task_id}
        elif task_id is not None:
            raise ValueError("Use either task_id or filters, not both.")
        unknown_filters = filters.keys() - _TASK_FILTER_COLUMNS.keys()
        if unknown_filters:
            raise ValueError(f"Unsupported Task filter fields: {sorted(unknown_filters)}")
        if not updates and not set_completion_time:
            return False

        assignments = [
            f"{_TASK_UPDATE_COLUMNS[field]} = ?" for field in updates
        ]
        if set_completion_time:
            assignments.append("[complete_time] = GETDATE()")

        conditions = []
        where_values = []
        for field, value in filters.items():
            column = _TASK_FILTER_COLUMNS[field]
            if value is None:
                conditions.append(f"{column} IS NULL")
            elif isinstance(value, (list, tuple, set)):
                if not value:
                    return False
                placeholders = ", ".join("?" for _ in value)
                conditions.append(f"{column} IN ({placeholders})")
                where_values.extend(value)
            else:
                conditions.append(f"{column} = ?")
                where_values.append(value)

        set_clause = ", ".join(assignments)
        where_clause = " AND ".join(conditions)
        params = [*updates.values(), *where_values]
        if capture_updated_id:
            cursor.execute(
                f"""
                SET NOCOUNT ON;
                DECLARE @updated TABLE ([id] INT);
                UPDATE [Task] SET {set_clause}
                OUTPUT INSERTED.[id] INTO @updated ([id])
                WHERE {where_clause};
                SELECT [id] FROM @updated;
                """,
                *params,
            )
            return cursor.fetchone() is not None
        update_sql = f"UPDATE [Task] SET {set_clause} WHERE {where_clause}"
        cursor.execute(update_sql, *params)
        return cursor.rowcount > 0

    def get_task_by_id(self, task_id: int) -> Optional[TaskResponse]:
        """Retrieve task details and attached resources by task_id."""
        conn = self._open_connection()
        if not conn:
            return None
        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT
                    t.[id], t.[title], t.[description], t.[due_date],
                    t.[personal], t.[user_id], t.[project_id],
                    t.[sprint_id], t.[purpose_id], t.[status],
                    t.[assigned_time], r.[url], t.[parent_task_id],
                    t.[review]
                FROM [Task] t
                LEFT JOIN [Resource] r ON r.[task_id] = t.[id]
                WHERE t.[id] = ?
                """,
                task_id,
            )
            rows = cursor.fetchall()
            if not rows:
                return None

            first = rows[0]
            attachments = [r[11] for r in rows if r[11]]
            assigned_time = (
                first[10].isoformat() if hasattr(first[10], "isoformat") else first[10]
            )
            due_date = (
                first[3].isoformat() if hasattr(first[3], "isoformat") else str(first[3])
            )
            return TaskResponse(
                id=int(first[0]),
                title=first[1] or "",
                description=first[2] or "",
                assigned_time=assigned_time,
                due_date=due_date,
                personal=bool(first[4]) if first[4] is not None else False,
                user_id=int(first[5]),
                project_id=int(first[6]),
                sprint_id=first[7],
                purpose_id=first[8],
                attachments=attachments,
                status=first[9],
                parent_task_id=first[12],
                review=first[13] if len(first) > 13 else None,
            )
        except Exception as e:
            logger.error(f"Error retrieving task {task_id}: {e}")
            return None
        finally:
            conn.close()

    def update_task_status_to_todo(self, task_id: int) -> bool:
        """Update task status from 'pending-accept' to 'to-do'."""
        conn = self._open_connection()
        if not conn:
            return False
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            updated = self.update_task_record(
                cursor,
                None,
                {"status": "to-do"},
                filters={"id": task_id, "status": "pending-accept"},
            )
            if updated:
                conn.commit()
                return True
            conn.rollback()
            return False
        except Exception as e:
            conn.rollback()
            logger.error(f"Error updating task {task_id} to to-do: {e}")
            return False
        finally:
            conn.close()

    def update_task_status_atomic(
        self,
        task_id: int,
        expected_status: str,
        new_status: str,
        review: Optional[str] = None,
    ) -> bool:
        """Atomically update task status checking expected_status for optimistic locking."""
        conn = self._open_connection()
        if not conn:
            return False
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            if new_status == "done":
                cursor.execute(
                    """
                    SELECT 1
                    FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                    WHERE [id] = ? AND [status] = ?
                    """,
                    task_id,
                    expected_status,
                )
                if not cursor.fetchone():
                    conn.rollback()
                    return False
                cursor.execute(
                    """
                    SELECT 1
                    FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                    WHERE [parent_task_id] = ? AND [status] <> 'done'
                    """,
                    task_id,
                )
                if cursor.fetchone():
                    conn.rollback()
                    return False
            updates = {"status": new_status}
            if new_status == "done":
                updates["review"] = review
            updated = self.update_task_record(
                cursor,
                None,
                updates,
                filters={"id": task_id, "status": expected_status},
                set_completion_time=new_status == "done",
            )
            if updated:
                conn.commit()
                return True
            conn.rollback()
            return False
        except Exception as e:
            conn.rollback()
            logger.error(f"Error atomically updating task {task_id} status: {e}")
            return False
        finally:
            conn.close()

    def get_project_tasks(self, project_id: int):
        conn = self._open_connection()

        if conn:
            try:
                cursor = conn.cursor()

                cursor.execute(
                    """
                    SELECT
                        t.id, t.title, t.description, t.due_date,
                        t.personal, t.user_id, t.project_id,
                        t.sprint_id, t.purpose_id, t.status,
                        t.assigned_time,
                        r.url,
                        t.parent_task_id,
                        t.review
                    FROM Task t
                    LEFT JOIN Resource r ON r.task_id = t.id
                    WHERE t.project_id = ?
                    ORDER BY t.id
                    """,
                    (project_id,),
                )

                tasks_dict = {}

                for row in cursor.fetchall():
                    task_id = row[0]

                    if task_id not in tasks_dict:
                        tasks_dict[task_id] = {
                            "id": row[0],
                            "title": row[1],
                            "description": row[2],
                            "due_date": row[3].isoformat() if row[3] else None,
                            "personal": row[4],
                            "user_id": row[5],
                            "project_id": row[6],
                            "sprint_id": row[7],
                            "purpose_id": row[8],
                            "status": row[9],
                            "assigned_time": row[10].isoformat() if row[10] else None,
                            "parent_task_id": row[12] if len(row) > 12 else None,
                            "review": row[13] if len(row) > 13 else None,
                            "attachments": [],
                        }

                    if row[11] is not None:
                        tasks_dict[task_id]["attachments"].append(row[11])

                return [TaskResponse(**task) for task in tasks_dict.values()]

            except Exception as e:
                logger.error(f"Error retrieving tasks for project_id {project_id}: {e}")
                raise

            finally:
                conn.close()

        return []

    def add_task(self, task: TaskResponse):
        conn = self._open_connection()

        if conn:
            try:
                # Assigned time = current time
                task.assigned_time = datetime.now()

                if isinstance(task.due_date, str):
                    task.due_date = datetime.fromisoformat(task.due_date)

                if task.sprint_id == 0:
                    task.sprint_id = None
                if task.purpose_id == 0:
                    task.purpose_id = None

                cursor = conn.cursor()
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    INSERT INTO Task (title, description, assigned_time, due_date, personal, user_id, project_id, sprint_id, purpose_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                    SELECT CAST(SCOPE_IDENTITY() AS INT);
                    """,
                    (
                        task.title,
                        task.description,
                        task.assigned_time,
                        task.due_date,
                        task.personal,
                        task.user_id,
                        task.project_id,
                        task.sprint_id,
                        task.purpose_id,
                    ),
                )
                task_id = cursor.fetchone()[0]
                if cursor.rowcount == 0:
                    logger.warning(
                        f"Failed to insert task '{task.title}' into the database. No changes made."
                    )
                    return False

                conn.commit()

                for attachment_url in task.attachments:
                    cursor.execute(
                        "INSERT INTO Resource (task_id, url) VALUES (?, ?)",
                        (task_id, attachment_url),
                    )
                    if cursor.rowcount == 0:
                        logger.warning(
                            f"Failed to insert resource '{attachment_url}' for task_id {task_id}. No changes made."
                        )
                        return False
                return True
            except Exception as e:
                conn.rollback()
                logger.error(f"Error adding new task: {e}")
                return False
            finally:
                conn.close()

    def update_task(self, task: TaskResponse):
        conn = self._open_connection()

        if conn:
            try:
                # If task.review is not None and task.status is not 'done' or not 'rework-requested', raise an error
                if task.review is not None and task.status not in ['done', 'rework-requested']:
                    logger.warning(
                        f"Cannot set review for task_id {task.id} with status '{task.status}'. No changes made."
                    )
                    return False

                # If task.assigned_time is None, do not update it
                if task.assigned_time is None:
                    task.assigned_time = self.get_task_assigned_time(task.id)

                # Turn assigned_time and due_date into datetime objects if they are strings
                if isinstance(task.assigned_time, str):
                    task.assigned_time = datetime.fromisoformat(task.assigned_time)
                if isinstance(task.due_date, str):
                    task.due_date = datetime.fromisoformat(task.due_date)

                if task.sprint_id == 0:
                    task.sprint_id = None
                if task.purpose_id == 0:
                    task.purpose_id = None

                cursor = conn.cursor()
                updated = self.update_task_record(
                    cursor,
                    task.id,
                    {
                        "title": task.title,
                        "description": task.description,
                        "assigned_time": task.assigned_time,
                        "due_date": task.due_date,
                        "personal": task.personal,
                        "user_id": task.user_id,
                        "project_id": task.project_id,
                        "sprint_id": task.sprint_id,
                        "purpose_id": task.purpose_id,
                        "status": task.status,
                        "review": task.review,
                    },
                )
                if not updated:
                    logger.warning(
                        f"No task found with id {task.id} to update. No changes made."
                    )
                    return False
                conn.commit()
                return True
            except Exception as e:
                conn.rollback()
                logger.error(f"Error updating task with id {task.id}: {e}")
                return False
            finally:
                conn.close()

    def get_task_assigned_time(self, task_id: int):
        conn = self._open_connection()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT assigned_time FROM Task WHERE id = ?",
                    (task_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info(f"No task found with id: {task_id}")
                    return None
                assigned_time = row[0]
                return assigned_time
            except Exception as e:
                logger.error(f"Error retrieving assigned_time for task_id {task_id}: {e}")
            finally:
                conn.close()

    def get_tasks(self, user_id: int, project_id: int):
        conn = self._open_connection()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT id, title, description, due_date, status
                    FROM Task
                    WHERE user_id = ? AND project_id = ?
                    """,
                    (user_id, project_id),
                )
                tasks = []
                # return in dd-mm-yyyy format
                for row in cursor.fetchall():
                    task = {
                        "id": row[0],
                        "title": row[1],
                        "description": row[2],
                        "due_date": row[3].strftime("%d/%m/%Y") if row[3] else None,
                        "status": row[4],
                    }
                    tasks.append(task)
                return tasks
            except Exception as e:
                logger.error(f"Error retrieving tasks for user_id {user_id}: {e}")
            finally:
                conn.close()

    @staticmethod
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
