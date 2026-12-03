"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from datetime import date
from typing import Optional, Any
from fastapi import HTTPException
from ...database.database_connection import get_db_connection
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from ..tasks.repository import ManualTaskRepository

logger = logging.getLogger(__name__)

class OrganizationRepository:
    """Database-backed persistence operations for project organization."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    def _require_project_exists(self, cursor, project_id: int) -> None:
        cursor.execute("SELECT 1 FROM [Project] WHERE [id] = ?", (project_id,))
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail=f"Project {project_id} not found.")

    def _validate_sprint_date_order(self, start_date: str, end_date: str) -> None:
        try:
            start = date.fromisoformat(str(start_date)[:10])
            end = date.fromisoformat(str(end_date)[:10])
        except ValueError as exc:
            raise HTTPException(
                status_code=422, detail="Sprint dates must be valid YYYY-MM-DD values."
            ) from exc
        if end < start:
            raise HTTPException(
                status_code=400, detail="End date must be on or after start date."
            )

    def _require_valid_project_tasks(self, cursor, project_id: int, task_ids: list[int]) -> list[int]:
        unique_ids = list(dict.fromkeys(int(tid) for tid in task_ids))
        if not unique_ids:
            return []
        placeholders = ",".join("?" for _ in unique_ids)
        cursor.execute(
            f"SELECT [id] FROM [Task] WHERE [project_id] = ? AND [personal] = 0 AND [id] IN ({placeholders})",
            (project_id, *unique_ids),
        )
        found_ids = {int(row[0]) for row in cursor.fetchall()}
        missing = [tid for tid in unique_ids if tid not in found_ids]
        if missing:
            raise HTTPException(
                status_code=404,
                detail=f"Official task(s) {missing} not found in project {project_id}.",
            )
        return unique_ids

    def get_project_sprints(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id, name, description, start_date, end_date FROM Sprint WHERE project_id = ?",
                    (project_id,),
                )
                sprints = [
                    Sprint(
                        id=row[0],
                        name=row[1],
                        description=row[2],
                        start_date=row[3].isoformat() if row[3] else None,
                        end_date=row[4].isoformat() if row[4] else None,
                        project_id=project_id,
                    )
                    for row in cursor.fetchall()
                ]
                return sprints
            except Exception as e:
                logger.error(f"Error retrieving sprints for project_id {project_id}: {e}")
            finally:
                conn.close()

    def get_project_purposes(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id, description FROM Purpose WHERE project_id = ?",
                    (project_id,),
                )
                purposes = [
                    Purpose(
                        id=row[0],
                        description=row[1],
                        project_id=project_id,
                    )
                    for row in cursor.fetchall()
                ]
                return purposes
            except Exception as e:
                logger.error(f"Error retrieving purposes for project_id {project_id}: {e}")
            finally:
                conn.close()

    def create_sprint(
        self,
        project_id: int,
        name: str,
        description: Optional[str],
        start_date: str,
        end_date: str,
    ) -> Sprint:
        """Insert a new row into [Sprint] for `project_id` and return the created `Sprint`."""
        self._validate_sprint_date_order(start_date, end_date)
        conn = self.connection_factory()
        try:
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id])
                VALUES (?, ?, ?, ?, ?);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                (name, description, start_date, end_date, project_id),
            )
            sprint_id = int(cursor.fetchone()[0])
            conn.commit()
            return Sprint(
                id=sprint_id,
                name=name,
                description=description,
                start_date=start_date,
                end_date=end_date,
                project_id=project_id,
            )
        except HTTPException:
            conn.rollback()
            raise
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def create_purpose(self, project_id: int, description: str) -> Purpose:
        """Insert a new row into [Purpose] for `project_id` and return the created `Purpose`."""
        conn = self.connection_factory()
        try:
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO [Purpose] ([description], [project_id])
                VALUES (?, ?);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                (description, project_id),
            )
            purpose_id = int(cursor.fetchone()[0])
            conn.commit()
            return Purpose(id=purpose_id, description=description, project_id=project_id)
        except HTTPException:
            conn.rollback()
            raise
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _assign_unassigned_tasks(
        self, cursor, project_id: int, task_ids: list[int], field: str, destination_id: int,
    ) -> None:
        unique_ids = self._require_valid_project_tasks(cursor, project_id, task_ids)
        for task_id in sorted(unique_ids):
            updated = ManualTaskRepository().update_task_record(
                cursor,
                None,
                {field: destination_id},
                filters={"id": task_id, "project_id": project_id, "personal": False, field: None},
                capture_updated_id=True,
            )
            if not updated:
                raise HTTPException(
                    409, f"Task {task_id} is no longer available for assignment."
                )

    def assign_tasks_to_sprint(self, project_id: int, sprint_id: int, task_ids: list[int]) -> None:
        """Assign official tasks in `project_id` to `sprint_id`."""
        conn = self.connection_factory()
        try:
            conn.autocommit = False
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                "SELECT 1 FROM [Sprint] WHERE [id] = ? AND [project_id] = ?",
                (sprint_id, project_id),
            )
            if cursor.fetchone() is None:
                raise HTTPException(
                    status_code=404,
                    detail=f"Sprint {sprint_id} not found in project {project_id}.",
                )
            self._assign_unassigned_tasks(cursor, project_id, task_ids, "sprint_id", sprint_id)
            # SQL draft wiring:
            # remove_tasks_from_pending_proposal(cursor, project_id, "sprint", task_ids)
            conn.commit()
        except HTTPException:
            conn.rollback()
            raise
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def assign_tasks_to_purpose(self, project_id: int, purpose_id: int, task_ids: list[int]) -> None:
        """Assign official tasks in `project_id` to `purpose_id`."""
        conn = self.connection_factory()
        try:
            conn.autocommit = False
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                "SELECT 1 FROM [Purpose] WHERE [id] = ? AND [project_id] = ?",
                (purpose_id, project_id),
            )
            if cursor.fetchone() is None:
                raise HTTPException(
                    status_code=404,
                    detail=f"Purpose {purpose_id} not found in project {project_id}.",
                )
            self._assign_unassigned_tasks(cursor, project_id, task_ids, "purpose_id", purpose_id)
            # SQL draft wiring:
            # remove_tasks_from_pending_proposal(cursor, project_id, "purpose", task_ids)
            conn.commit()
        except HTTPException:
            conn.rollback()
            raise
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def get_unsprinted_tasks(self, project_id: int) -> list[dict[str, Any]]:
        """Fetch all official tasks (`personal = 0`) in `project_id` where `sprint_id IS NULL`."""
        conn = self.connection_factory()
        try:
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                """
                SELECT [id], [title], [description], [due_date], [status], [purpose_id]
                FROM [Task]
                WHERE [project_id] = ? AND [personal] = 0 AND [sprint_id] IS NULL
                ORDER BY [due_date] ASC, [id] ASC
                """,
                (project_id,),
            )
            return [
                {
                    "id": int(row[0]),
                    "title": row[1],
                    "description": row[2],
                    "due_date": row[3].isoformat() if hasattr(row[3], "isoformat") else row[3],
                    "status": row[4],
                    "purpose_id": row[5],
                }
                for row in cursor.fetchall()
            ]
        finally:
            conn.close()

    def get_unpurposed_tasks(self, project_id: int) -> list[dict[str, Any]]:
        """Fetch all official tasks (`personal = 0`) in `project_id` where `purpose_id IS NULL`."""
        conn = self.connection_factory()
        try:
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                """
                SELECT [id], [title], [description], [due_date], [status], [sprint_id]
                FROM [Task]
                WHERE [project_id] = ? AND [personal] = 0 AND [purpose_id] IS NULL
                ORDER BY [id] ASC
                """,
                (project_id,),
            )
            return [
                {
                    "id": int(row[0]),
                    "title": row[1],
                    "description": row[2],
                    "due_date": row[3].isoformat() if hasattr(row[3], "isoformat") else row[3],
                    "status": row[4],
                    "sprint_id": row[5],
                }
                for row in cursor.fetchall()
            ]
        finally:
            conn.close()

    def apply_sprint_proposal_to_db(
        self,
        project_id: int,
        sprints: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ) -> None:
        """Atomically apply an approved AI sprint proposal in a single transaction."""
        conn = self.connection_factory()
        try:
            conn.autocommit = False
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            used_keys = {key for item in assignments if (key := item.get("sprint_key"))}
            key_to_id: dict[str, int] = {}
            for sprint in sprints:
                if sprint.get("sprint_id") is not None:
                    sid = int(sprint["sprint_id"])
                    cursor.execute(
                        "SELECT 1 FROM [Sprint] WHERE [id] = ? AND [project_id] = ?",
                        (sid, project_id),
                    )
                    if cursor.fetchone() is None:
                        raise HTTPException(
                            status_code=404,
                            detail=f"Sprint {sid} not found in project {project_id}.",
                        )
                    key_to_id[sprint["sprint_key"]] = sid
                elif sprint["sprint_key"] in used_keys:
                    self._validate_sprint_date_order(sprint["start_date"], sprint["end_date"])
                    cursor.execute(
                        """
                        SET NOCOUNT ON;
                        INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id])
                        VALUES (?, ?, ?, ?, ?);
                        SELECT CAST(SCOPE_IDENTITY() AS INT);
                        """,
                        (
                            sprint["name"],
                            sprint.get("description"),
                            sprint["start_date"],
                            sprint["end_date"],
                            project_id,
                        ),
                    )
                    key_to_id[sprint["sprint_key"]] = int(cursor.fetchone()[0])

            for item in assignments:
                sprint_key = item.get("sprint_key")
                if not sprint_key:
                    continue
                if sprint_key not in key_to_id:
                    raise HTTPException(
                        status_code=400, detail=f"Unknown sprint_key '{sprint_key}'."
                    )
                updated = ManualTaskRepository().update_task_record(
                    cursor,
                    None,
                    {"sprint_id": key_to_id[sprint_key]},
                    filters={
                        "id": int(item["task_id"]),
                        "project_id": project_id,
                        "personal": False,
                        "sprint_id": None,
                    },
                )
                if not updated:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Task {item['task_id']} was already assigned to a sprint or does not exist.",
                    )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def apply_purpose_proposal_to_db(
        self,
        project_id: int,
        purposes: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ) -> None:
        """Atomically apply an approved AI purpose proposal in a single transaction."""
        conn = self.connection_factory()
        try:
            conn.autocommit = False
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            used_keys = {key for item in assignments if (key := item.get("purpose_key"))}
            key_to_id: dict[str, int] = {}
            for purpose in purposes:
                if purpose.get("purpose_id") is not None:
                    pid = int(purpose["purpose_id"])
                    cursor.execute(
                        "SELECT 1 FROM [Purpose] WHERE [id] = ? AND [project_id] = ?",
                        (pid, project_id),
                    )
                    if cursor.fetchone() is None:
                        raise HTTPException(
                            status_code=404,
                            detail=f"Purpose {pid} not found in project {project_id}.",
                        )
                    key_to_id[purpose["purpose_key"]] = pid
                elif purpose["purpose_key"] in used_keys:
                    cursor.execute(
                        """
                        SET NOCOUNT ON;
                        INSERT INTO [Purpose] ([description], [project_id])
                        VALUES (?, ?);
                        SELECT CAST(SCOPE_IDENTITY() AS INT);
                        """,
                        (purpose["description"], project_id),
                    )
                    key_to_id[purpose["purpose_key"]] = int(cursor.fetchone()[0])

            for item in assignments:
                purpose_key = item.get("purpose_key")
                if not purpose_key:
                    continue
                if purpose_key not in key_to_id:
                    raise HTTPException(
                        status_code=400, detail=f"Unknown purpose_key '{purpose_key}'."
                    )
                updated = ManualTaskRepository().update_task_record(
                    cursor,
                    None,
                    {"purpose_id": key_to_id[purpose_key]},
                    filters={
                        "id": int(item["task_id"]),
                        "project_id": project_id,
                        "personal": False,
                        "purpose_id": None,
                    },
                )
                if not updated:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Task {item['task_id']} was already assigned to a purpose or does not exist.",
                    )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
