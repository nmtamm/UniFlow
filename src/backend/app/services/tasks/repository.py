import logging
from contextlib import contextmanager
from ...database.database_connection import get_db_connection
from datetime import timezone
from datetime import datetime
from typing import Any, Dict, Optional, Union

# Tam's reminder: I will move the uploading phase to service, not in here
from ..storage.backblaze import BackblazeStorageBackend

# Import all necessary schemas
from ...schemas.task import (
    TaskResponse,
    ResourceCreate,
    TaskResource,
)

# Import all necessary error classes
from ...error.task import TaskError

# Import all necessary utilities
from ...utils.datetime import to_naive_utc_datetime, to_utc_isoformat

logger = logging.getLogger(__name__)


_TASK_UPDATE_COLUMNS = {
    "title": "[title]",
    "description": "[description]",
    "due_date": "[due_date]",
    "personal": "[personal]",
    "user_id": "[user_id]",
    "project_id": "[project_id]",
    "sprint_id": "[sprint_id]",
    "purpose_id": "[purpose_id]",
    "status": "[status]",
    "review": "[review]",
    "parent_task_id": "[parent_task_id]",
}
_TASK_FILTER_COLUMNS = {
    **_TASK_UPDATE_COLUMNS,
    "id": "[id]",
    "parent_task_id": "[parent_task_id]",
    "complete_time": "[complete_time]",
}


class TaskRepository:
    """Database persistence for manual task operations and task workflows."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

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
            raise TaskError(503, "Database is unavailable for manual task assignment.")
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
            if transactional:
                try:
                    conn.autocommit = True
                except Exception:
                    pass
            conn.close()

    def create(
        self,
        project_id: int,
        request: TaskResponse,
        files: Optional[list] = None,
        actor_user_id: Optional[int] = None,
    ) -> int:
        resources = []
        # Upload files to Backblaze B2 and store their URLs as resources
        for upload in files or []:
            if not getattr(upload, "filename", None):
                continue
            try:
                download_url = BackblazeStorageBackend().upload_stream_to_backblaze(
                    upload.file,
                    upload.filename,
                    getattr(upload, "content_type", None),
                )
            except Exception as exc:
                raise TaskError(
                    502, f"Failed to upload file '{upload.filename}' to storage."
                ) from exc
            resources.append(ResourceCreate(link=download_url))

        conn = self.connection_factory()
        if conn:
            cursor = conn.cursor()
            try:
                # Convert due date to naive UTC datetime for database storage
                try:
                    due_utc = to_naive_utc_datetime(request.due_date)
                except ValueError as exc:
                    raise TaskError(
                        422, "Invalid due_date format. Must be ISO 8601."
                    ) from exc
                if due_utc is None:
                    raise TaskError(422, "Invalid due_date format. Must be ISO 8601.")
                task_title = (
                    request.title or request.description.strip().splitlines()[0]
                )[:100]
                personal_bit = 1 if request.personal else 0
                # An assigned task waits for the member to accept it (UC 2.7); that status is also
                # what the notification trigger watches for. A personal task or rework task starts directly in to-do.
                task_status = (
                    "to-do" if (request.personal or request.is_rework) else "pending-accept"
                )

                cursor.execute(
                    "SELECT GETUTCDATE(), CAST(? AS DATETIME)",
                    due_utc,
                )
                assignment_row = cursor.fetchone()
                if not assignment_row or assignment_row[0] is None:
                    raise TaskError(503, "Database is unavailable.")
                assigned_time, stored_due_date = assignment_row
                if stored_due_date < assigned_time:
                    raise TaskError(
                        422, "due_date must be on or after the task assignment time."
                    )

                # Insert task with output table
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    DECLARE @out TABLE (id INT);
                    INSERT INTO [Task] ([title],
                        [description], [due_date],
                        [status], [personal], [user_id], [project_id],
                        [parent_task_id], [sprint_id], [purpose_id]
                    )
                    OUTPUT INSERTED.id INTO @out
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    SELECT id FROM @out;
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
                    raise TaskError(500, "Failed to insert task.")

                task_id = int(inserted[0])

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
                        raise TaskError(409, "Parent task is no longer in review.")

                conn.commit()  # Commit before uploading resources to avoid holding locks during potentially long uploads
            finally:
                if hasattr(cursor, "close"):
                    cursor.close()
                conn.close()

            # Insert web links if provided
            task_resources = []
            for link in request.resources or []:
                if link and link.strip():
                    resource = self.add_resource(
                        task_id, ResourceCreate(link=link.strip())
                    )
                    if resource:
                        task_resources.append(resource)

            # Stream binary files to Backblaze B2 if provided
            for resource in resources:
                if resource and resource.link:
                    res = self.add_resource(task_id, resource)
                    if res:
                        task_resources.append(res)

            return task_id

    def update(self, task_id: int, request: TaskResponse) -> None:
        conn = self.connection_factory()
        if conn:
            cursor = conn.cursor()
            try:
                updates = request.model_dump(exclude_unset=True)
                if not updates:
                    raise TaskError(400, "At least one field must be provided to update.")
                if "assigned_time" in updates:
                    raise TaskError(
                        400,
                        "assigned_time is managed by the database and cannot be updated.",
                    )

                for field, value in updates.items():
                    if field == "due_date":
                        # Convert due date to naive UTC datetime for database storage
                        try:
                            updates[field] = to_naive_utc_datetime(value)
                        except ValueError as exc:
                            raise TaskError(
                                422, "Invalid due_date format. Must be ISO 8601."
                            ) from exc

                # Remove not supported fields from updates
                for field in list(updates.keys()):
                    if field not in _TASK_UPDATE_COLUMNS:
                        del updates[field]

                # Real update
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
                    raise TaskError(409, "Task changed while being updated.")
            finally:
                if hasattr(cursor, "close"):
                    cursor.close()
                conn.close()

    def add_resource(
        self, task_id: int, request: ResourceCreate
    ) -> Union[TaskResource, dict]:
        conn = self.connection_factory()

        if conn:
            cursor = conn.cursor()
            try:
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
                    raise TaskError(500, "Failed to insert resource.")

                return TaskResource(
                    id=int(res_row[0]), task_id=task_id, link=request.link
                )
            finally:
                if hasattr(cursor, "close"):
                    cursor.close()
                conn.close()

    def remove_resource(self, task_id: int, resource_id: int) -> None:
        conn = self.connection_factory()
        if conn:
            cursor = conn.cursor()
            try:
                cursor.execute(
                    "DELETE FROM [Resource] WHERE [id] = ? AND [task_id] = ?",
                    resource_id,
                    task_id,
                )
            finally:
                if hasattr(cursor, "close"):
                    cursor.close()
                conn.close()

    def list_resources(self, task_id: int) -> list[TaskResource]:
        conn = self.connection_factory()
        if conn:
            cursor = conn.cursor()
            try:
                cursor.execute(
                    "SELECT [id], [url], [task_id] FROM [Resource] WHERE [task_id] = ?",
                    task_id,
                )
                return [
                    TaskResource(id=int(row[0]), link=row[1], task_id=int(row[2]))
                    for row in cursor.fetchall()
                ]
            finally:
                if hasattr(cursor, "close"):
                    cursor.close()
                conn.close()

    def task_context(self, task_id: int) -> Optional[Dict[str, Any]]:
        """The facts TaskService needs to decide who may change this task."""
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
        conn = self.connection_factory()
        if conn:
            cursor = conn.cursor()
            try:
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
                    raise TaskError(409, "Task changed while being deleted.")
            finally:
                if hasattr(cursor, "close"):
                    cursor.close()
                conn.close()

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
            raise ValueError(
                f"Unsupported Task update fields: {sorted(unknown_fields)}"
            )
        if filters is None:
            if task_id is None:
                raise ValueError("A Task ID or explicit Task filters are required.")
            filters = {"id": task_id}
        elif task_id is not None:
            raise ValueError("Use either task_id or filters, not both.")
        unknown_filters = filters.keys() - _TASK_FILTER_COLUMNS.keys()
        if unknown_filters:
            raise ValueError(
                f"Unsupported Task filter fields: {sorted(unknown_filters)}"
            )
        if not updates and not set_completion_time:
            return False

        assignments = [f"{_TASK_UPDATE_COLUMNS[field]} = ?" for field in updates]
        if set_completion_time:
            assignments.append("[complete_time] = GETUTCDATE()")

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
        cursor = None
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
            if cursor is not None:
                try:
                    cursor.close()
                except Exception:
                    pass
            try:
                conn.autocommit = True
            except Exception:
                pass
            conn.close()

    def get_project_tasks(self, project_id: int) -> list[TaskResponse]:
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
                        t.parent_task_id,
                        t.review
                    FROM Task t
                    WHERE t.project_id = ?
                    """,
                    (project_id,),
                )
                rows = cursor.fetchall()

                # Fetch all resources for the project tasks in one query to avoid N+1.
                task_ids = [row[0] for row in rows]
                resources_by_task: dict[int, list[TaskResource]] = {
                    tid: [] for tid in task_ids
                }
                if task_ids:
                    placeholders = ",".join("?" for _ in task_ids)
                    cursor.execute(
                        f"""
                        SELECT [id], [url], [task_id]
                        FROM [Resource]
                        WHERE [task_id] IN ({placeholders})
                        """,
                        tuple(task_ids),
                    )
                    for resource_row in cursor.fetchall():
                        task_id = int(resource_row[2])
                        resources_by_task.setdefault(task_id, []).append(
                            TaskResource(
                                id=int(resource_row[0]),
                                link=resource_row[1],
                                task_id=task_id,
                            )
                        )

                tasks = []
                for row in rows:
                    resources = resources_by_task.get(row[0], [])
                    tasks.append(
                        TaskResponse(
                            id=row[0],
                            title=row[1],
                            description=row[2],
                            due_date=to_utc_isoformat(row[3]),
                            personal=row[4],
                            user_id=row[5],
                            project_id=row[6],
                            sprint_id=row[7],
                            purpose_id=row[8],
                            status=row[9],
                            assigned_time=to_utc_isoformat(row[10]),
                            parent_task_id=row[11],
                            review=row[12],
                            resources=resources,
                        )
                    )
                return tasks
            except Exception as e:
                logger.error(f"Error retrieving tasks for project_id {project_id}: {e}")
                raise

            finally:
                conn.close()

        raise TaskError(503, "Could not load project tasks.")

    # Summary: Get tasks for bots command, return only id, title, description, due_date, status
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

    def get_project_tasks_for_reminders(self, project_id: int):
        """Return lightweight task rows for reminder derivation (no resources)."""
        conn = self._open_connection()
        if not conn:
            return []

        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT
                    t.id,
                    t.title,
                    t.description,
                    t.status,
                    t.project_id,
                    t.user_id,
                    t.assigned_time,
                    t.due_date
                FROM Task t
                WHERE t.project_id = ? AND t.personal = 0
                """,
                (project_id,),
            )
            rows = cursor.fetchall()
            tasks = []
            for row in rows:
                tasks.append(
                    {
                        "id": row[0],
                        "title": row[1],
                        "description": row[2],
                        "status": row[3],
                        "project_id": row[4],
                        "user_id": row[5],
                        "assigned_time": row[6],
                        "due_date": row[7],
                    }
                )
            return tasks
        except Exception as e:
            logger.error(
                f"Error retrieving reminder tasks for project_id {project_id}: {e}"
            )
            raise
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

    def update_task_sprint_id(self, task_id: int, sprint_id: Optional[int]) -> None:
        """Update the sprint_id of a task."""
        with self.connection(transactional=True) as conn:
            cursor = conn.cursor()
            updated = self.update_task_record(
                cursor,
                task_id,
                {"sprint_id": sprint_id},
            )
            if not updated:
                raise TaskError(409, "Task changed while being updated.")

    def update_task_purpose_id(self, task_id: int, purpose_id: Optional[int]) -> None:
        """Update the purpose_id of a task."""
        with self.connection(transactional=True) as conn:
            cursor = conn.cursor()
            updated = self.update_task_record(
                cursor,
                task_id,
                {"purpose_id": purpose_id},
            )
            if not updated:
                raise TaskError(409, "Task changed while being updated.")

    def get_task_by_id(self, task_id: int) -> Optional[TaskResponse]:
        """Retrieve a task by its ID."""
        conn = self._open_connection()
        if not conn:
            return None

        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT
                    t.id, t.title, t.description, t.due_date,
                    t.personal, t.user_id, t.project_id,
                    t.sprint_id, t.purpose_id, t.status,
                    t.assigned_time,
                    t.parent_task_id,
                    t.review
                FROM Task t
                WHERE t.id = ?
                """,
                (task_id,),
            )
            row = cursor.fetchone()
            if not row:
                return None

            # Fetch resources for the task
            cursor.execute(
                "SELECT [id], [url], [task_id] FROM [Resource] WHERE [task_id] = ?",
                (task_id,),
            )
            resources = [
                TaskResource(id=int(r[0]), link=r[1], task_id=int(r[2]))
                for r in cursor.fetchall()
            ]

            return TaskResponse(
                id=row[0],
                title=row[1],
                description=row[2],
                due_date=to_utc_isoformat(row[3]),
                personal=row[4],
                user_id=row[5],
                project_id=row[6],
                sprint_id=row[7],
                purpose_id=row[8],
                status=row[9],
                assigned_time=to_utc_isoformat(row[10]),
                parent_task_id=row[11],
                review=row[12],
                resources=resources,
            )
        except Exception as e:
            logger.error(f"Error retrieving task by id {task_id}: {e}")
            raise
        finally:
            conn.close()
