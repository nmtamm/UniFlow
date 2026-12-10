import logging
import pandas as pd

from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Optional

# Import necessary schemas
from ...schemas.task import (
    ExtractedTask,
    ExtractedTaskResponse,
    TaskResponse,
    TaskResource,
)

# Import necessary error classes
from ...error.extraction import ExtractionError

# Import necessary utilities
from ...database.database_connection import get_db_connection
from ...utils.datetime import to_utc_isoformat

logger = logging.getLogger(__name__)


@dataclass
class ProjectInfo:
    id: int
    name: str
    server_id: str
    platform: str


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
        self.connection_factory = connection_factory or get_db_connection

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:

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

            self.save_extracted_task_resource(task_id, task.resources)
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

    def get_extracted_tasks(
        self, project_id: int
    ) -> Optional[list[ExtractedTaskResponse]]:
        conn = self.connection_factory()

        if not conn:
            return None

        try:
            cursor = conn.cursor()

            cursor.execute(
                """
                SELECT
                    et.id,
                    et.title,
                    et.project_id,
                    et.description,
                    et.assigned_time,
                    et.due_date,
                    et.user_id,
                    et.sprint_id,
                    et.purpose_id
                FROM Temp_Extracted_Task et
                WHERE et.project_id = ?
                """,
                (project_id,),
            )
            rows = cursor.fetchall()
            extracted_tasks = []
            for row in rows:
                # Get resources for each task
                resources = self.list_extracted_resources(row[0])
                extracted_tasks.append(
                    ExtractedTaskResponse(
                        id=row[0],
                        title=row[1],
                        description=row[3],
                        due_date=to_utc_isoformat(row[5]),
                        user_id=row[6],
                        project_id=row[2],
                        sprint_id=row[7],
                        purpose_id=row[8],
                        attachments=resources,
                    )
                )

            return extracted_tasks
        except Exception as exc:
            logger.error(
                "Error retrieving extracted tasks for project_id %s: %s",
                project_id,
                exc,
            )
            return None

        finally:
            conn.close()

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

    # def get_extracted_task(self, project_id: int, task_id: int):
    #     try:
    #         extracted_tasks = self.get_extracted_tasks(project_id)
    #         if extracted_tasks is None:
    #             return None
    #         for task in extracted_tasks:
    #             if task.id == task_id:
    #                 return task
    #         logger.warning(
    #             "No extracted task found with id %s in project_id %s.",
    #             task_id,
    #             project_id,
    #         )
    #         return None
    #     except Exception as exc:
    #         logger.error("Error retrieving extracted task with id %s: %s", task_id, exc)
    #         return None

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

    def list_extracted_resources(self, extracted_task_id: int) -> list[TaskResource]:
        conn = self.connection_factory()
        if conn:
            cursor = conn.cursor()
            cursor.execute(
                """SELECT [id], [extracted_task_id], [url]
                FROM [Temp_Extracted_Task_Resource]
                WHERE [extracted_task_id] = ?""",
                extracted_task_id,
            )
            return [row[2] for row in cursor.fetchall()]
