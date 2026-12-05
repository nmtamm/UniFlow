"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from datetime import date
from typing import Optional, Any
from fastapi import HTTPException
from ...database.database_connection import get_db_connection
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from typing import Protocol

logger = logging.getLogger(__name__)


class TaskUpdater(Protocol):
    def update_task_record(
        self, cursor, task_id, updates: dict, *, filters: dict
    ) -> bool: ...


class OrganizationRepository:
    """Database-backed persistence operations for project organization."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    def _require_project_exists(self, cursor, project_id: int) -> None:
        cursor.execute("SELECT 1 FROM [Project] WHERE [id] = ?", (project_id,))
        if cursor.fetchone() is None:
            raise HTTPException(
                status_code=404, detail=f"Project {project_id} not found."
            )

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
            return Purpose(
                id=purpose_id, description=description, project_id=project_id
            )
        except HTTPException:
            conn.rollback()
            raise
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def apply_sprint_proposal_to_db(
        self,
        project_id: int,
        sprints: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
        task_backend: TaskUpdater,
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
                    self._validate_sprint_date_order(
                        sprint["start_date"], sprint["end_date"]
                    )
                    self.create_sprint(
                        project_id=project_id,
                        name=sprint["name"],
                        description=sprint.get("description"),
                        start_date=sprint["start_date"],
                        end_date=sprint["end_date"],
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
                updated = task_backend.update_task_record(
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
        task_backend: TaskUpdater,
    ) -> None:
        """Atomically apply an approved AI purpose proposal in a single transaction."""
        conn = self.connection_factory()
        try:
            conn.autocommit = False
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            used_keys = {
                key for item in assignments if (key := item.get("purpose_key"))
            }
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
                    self.create_purpose(
                        project_id=project_id, description=purpose["description"]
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
                updated = task_backend.update_task_record(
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
