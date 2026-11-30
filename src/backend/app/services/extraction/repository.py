"""SQL Server persistence for task extraction and assignment."""

import logging
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Union

from ...schemas.task import ExtractedTaskItem
from .service import ExtractionError
from ..projects.repository import update_project_record
from ..tasks.repository import update_task_record
import logging
import pandas as pd
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any, Union
from ...database.database_connection import get_db_connection
from ...schemas.task import (
    TaskResponse, ExtractedTask,
    ExtractedTaskResponse, ExtractedTaskItem,
)


logger = logging.getLogger(__name__)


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
            from ...database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise ExtractionError(503, "Database is unavailable for task extraction.")
        try:
            yield conn
        finally:
            conn.close()

    def accept_extracted_task(
        self, conn, task_id: int, user_id: Optional[int] = None
    ) -> bool:
        """Confirm candidate task acceptance (Round 2 review), changing status to 'to-do'."""
        cursor = conn.cursor()
        filters = {"id": task_id, "status": "pending-accept"}
        if user_id:
            filters["user_id"] = user_id
        updated = update_task_record(
            cursor, None, {"status": "to-do"}, filters=filters
        )

        if not updated:
            cursor.execute(
                "SELECT [user_id], [status] FROM [Task] WHERE [id] = ?", task_id
            )
            row = cursor.fetchone()
            if not row:
                raise ExtractionError(404, f"Task ID = {task_id} not found.")

            task_owner_id, task_status = row[0], row[1]
            if user_id and task_owner_id != user_id:
                raise ExtractionError(
                    403,
                    f"User (User ID = {user_id}) does not have permission to accept Task ID = {task_id} "
                    f"(this task is assigned to User ID = {task_owner_id}).",
                )

            if task_status == "to-do":
                return True
            raise ExtractionError(
                400,
                f"Task ID = {task_id} is currently in '{task_status}' status and cannot be accepted again.",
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


_extraction_repo = ExtractionRepository()

_TEMP_EXTRACTED_TASK_UPDATE_COLUMNS = {
    "title": "[title]",
    "description": "[description]",
    "due_date": "[due_date]",
    "user_id": "[user_id]",
    "sprint_id": "[sprint_id]",
    "purpose_id": "[purpose_id]",
}


def update_temp_extracted_task_record(
    cursor,
    updates: dict[str, Any],
    *,
    task_id: Optional[int] = None,
    user_id: Optional[int] = None,
) -> bool:
    unknown_fields = updates.keys() - _TEMP_EXTRACTED_TASK_UPDATE_COLUMNS.keys()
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
        f"{_TEMP_EXTRACTED_TASK_UPDATE_COLUMNS[field]} = ?" for field in fields
    )
    selector_column = "[id]" if task_id is not None else "[user_id]"
    selector_value = task_id if task_id is not None else user_id
    cursor.execute(
        f"UPDATE [Temp_Extracted_Task] SET {set_clause} WHERE {selector_column} = ?",
        *(updates[field] for field in fields),
        selector_value,
    )
    return cursor.rowcount != 0

def update_latest_extraction_time(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Updating latest extraction time for server_id: {server_id}")
            # convert latest_extraction_time to datetime object
            latest_extraction_time = pd.Timestamp.now(tz="UTC")
            cursor = conn.cursor()
            update_project_record(
                cursor,
                {"latest_extraction_time": latest_extraction_time},
                server_id=server_id,
            )
        except Exception as e:
            conn.rollback()
            logger.error(f"Error updating latest extraction time: {e}")
        finally:
            conn.close()

def save_extracted_task(task: ExtractedTask, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Saving extracted task: {task}")
            purpose_id = None
            sprint_id = None
            cursor = conn.cursor()

            if task.purpose:
                # Get the purpose_id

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
                # Get the sprint_id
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
                # Get the user_id
                cursor.execute(
                    "SELECT user_id FROM Project_Member WHERE project_id = ? AND messaging_account_id = ?",
                    (project_id, task.user_id),
                )
                id_row = cursor.fetchone()
                if id_row is None:
                    logger.warning(
                        f"User with messaging_account_id '{task.user_id}' not found in project_id {project_id}. Task will be saved without user assignment."
                    )
                    user_id = None
                else:
                    user_id = id_row[0]
            else:
                user_id = None

            # Keep assigned_time null since it should be set only when the task is accepted by member
            task.assigned_time = None

            # Convert assigned_time and due_date to datetime objects if they are strings
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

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

            # Get the newly inserted task_id
            task_id = cursor.fetchone()[0]

            conn.commit()

            # Save the attachments for the task
            save_extracted_task_resource(task_id, task.attachments)

            logger.info(f"Extracted tasks saved successfully.")
        except Exception as e:
            conn.rollback()
            logger.error(f"Error saving extracted tasks: {e}")
            conn.close()

def save_extracted_task_resource(task_id: int, resource_url: list[str]):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Saving extracted task resources for task_id: {task_id}")
            cursor = conn.cursor()
            for url in resource_url:
                cursor.execute(
                    "insert into Temp_Extracted_Task_Resource (extracted_task_id, url) values (?, ?)",
                    (task_id, url),
                )
            conn.commit()
            logger.info(
                f"Extracted task resources saved successfully for task_id: {task_id}"
            )
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error saving extracted task resources for task_id {task_id}: {e}"
            )
        finally:
            conn.close()

def get_extracted_tasks(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving extracted tasks for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                """
                select id, title, project_id, description, due_date, user_id, sprint_id, purpose_id
                from Temp_Extracted_Task
                where project_id = ?
                """,
                (project_id,),
            )
            tasks = []
            for row in cursor.fetchall():
                task = {
                    "id": row[0],
                    "title": row[1],
                    "project_id": row[2],
                    "description": row[3],
                    "due_date": row[4],
                    "user_id": row[5],
                    "sprint_id": row[6],
                    "purpose_id": row[7],
                }
                tasks.append(task)

            for task in tasks:
                cursor.execute(
                    "SELECT url FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                    (task["id"],),
                )
                attachments = [row[0] for row in cursor.fetchall()]
                task["attachments"] = attachments
            return tasks
        except Exception as e:
            logger.error(
                f"Error retrieving extracted tasks for project_id {project_id}: {e}"
            )
        finally:
            conn.close()

def delete_extracted_task(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Deleting extracted task with id: {task_id}")
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Extracted_Task WHERE id = ?",
                (task_id,),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No extracted task found with id {task_id} to delete. No changes made."
                )
                return False
            conn.commit()

            logger.info(f"Extracted task with id {task_id} deleted successfully.")
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error deleting extracted task with id {task_id}: {e}")
            return False
        finally:
            conn.close()

def delete_extracted_task_resource(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Deleting extracted task resources for task_id: {task_id}")
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                (task_id,),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No extracted task resources found for task_id {task_id} to delete. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"Extracted task resources for task_id {task_id} deleted successfully."
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error deleting extracted task resources for task_id {task_id}: {e}"
            )
            return False
        finally:
            conn.close()

def get_extracted_task(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving extracted task with id: {task_id}")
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
                logger.info(f"No extracted task found with id: {task_id}")
                return None

            task = {
                "title": row[0],
                "description": row[1],
                "assigned_time": row[2],
                "due_date": row[3],
                "user_id": row[4],
                "project_id": row[5],
                "sprint_id": row[6],
                "purpose_id": row[7],
                "personal": False,  # default value
            }

            cursor.execute(
                "SELECT url FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                (task_id,),
            )
            attachments = [row[0] for row in cursor.fetchall()]
            task["attachments"] = attachments

            # convert assigned_time and due_date to ISO format strings
            if task["assigned_time"]:
                task["assigned_time"] = task["assigned_time"].isoformat()
            if task["due_date"]:
                task["due_date"] = task["due_date"].isoformat()

            task["personal"] = False

            # Form into Task object
            task = TaskResponse(
                title=task["title"],
                description=task["description"],
                assigned_time=task["assigned_time"],
                due_date=task["due_date"],
                user_id=task["user_id"],
                project_id=task["project_id"],
                sprint_id=task["sprint_id"],
                purpose_id=task["purpose_id"],
                attachments=task["attachments"],
                personal=task["personal"],
                id=task_id,
                status="",
            )

            logger.info(f"Extracted task retrieved successfully: {task}")
            return task
        except Exception as e:
            logger.error(f"Error retrieving extracted task with id {task_id}: {e}")
        finally:
            conn.close()

def edit_extracted_task(task: ExtractedTaskResponse):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Editing extracted task with id: {task.id}")

            # Turn assigned_time and due_date into datetime objects if they are strings
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

            if task.sprint_id == 0:
                task.sprint_id = None
            if task.purpose_id == 0:
                task.purpose_id = None

            cursor = conn.cursor()
            updated = update_temp_extracted_task_record(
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
                    f"No extracted task found with id {task.id} to edit. No changes made."
                )
                return False

            conn.commit()
            logger.info(f"Extracted task with id {task.id} edited successfully.")
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error editing extracted task with id {task.id}: {e}")
            return False
        finally:
            conn.close()
