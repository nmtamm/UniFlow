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
        is_proposed: bool = False,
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
                INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id], [is_proposed])
                VALUES (?, ?, ?, ?, ?, ?);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                (name, description, start_date, end_date, project_id, is_proposed),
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
                is_proposed=is_proposed,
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

    def get_project_sprints(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id, name, description, start_date, end_date, is_proposed FROM Sprint WHERE project_id = ?",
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
                        is_proposed=bool(row[5]),
                    )
                    for row in cursor.fetchall()
                ]
                return sprints
            except Exception as e:
                logger.error(
                    f"Error retrieving sprints for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_project_purposes(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id, description, is_proposed FROM Purpose WHERE project_id = ?",
                    (project_id,),
                )
                purposes = [
                    Purpose(
                        id=row[0],
                        description=row[1],
                        project_id=project_id,
                        is_proposed=bool(row[2]),
                    )
                    for row in cursor.fetchall()
                ]
                return purposes
            except Exception as e:
                logger.error(
                    f"Error retrieving purposes for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def promote_proposed_sprint(self, project_id: int, sprint_id: int) -> None:
        """Promote a proposed sprint to an official sprint."""
        conn = self.connection_factory()
        try:
            cursor = conn.cursor()
            self._require_project_exists(cursor, project_id)
            cursor.execute(
                "UPDATE Sprint SET is_proposed = 0 WHERE id = ? AND project_id = ? AND is_proposed = 1",
                (sprint_id, project_id),
            )
            if cursor.rowcount == 0:
                raise HTTPException(
                    status_code=404,
                    detail=f"Proposed sprint {sprint_id} not found in project {project_id}.",
                )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def add_or_update_proposal(
        self, sprint_id: int, purpose_id: int, task_ids: list[int]
    ):
        if sprint_id is not None and purpose_id is not None:
            raise ValueError("Cannot specify both sprint_id and purpose_id.")

        if sprint_id is None and purpose_id is None:
            raise ValueError("Must specify either sprint_id or purpose_id.")

        conn = self.connection_factory()
        if conn:
            try:
                cursor = conn.cursor()

                # Check if task id already existed in Temp_Proposal
                already_exists_task_ids = []
                for task_id in task_ids:
                    cursor.execute(
                        "SELECT 1 FROM Temp_Proposal WHERE task_id = ?",
                        (task_id,),
                    )
                    if cursor.fetchone() is not None:
                        already_exists_task_ids.append(task_id)

                if already_exists_task_ids:
                    # Update existing records
                    for task_id in already_exists_task_ids:
                        if sprint_id is not None:
                            cursor.execute(
                                "UPDATE Temp_Proposal SET sprint_id = ?, purpose_id = NULL WHERE task_id = ?",
                                (sprint_id, task_id),
                            )
                        else:
                            cursor.execute(
                                "UPDATE Temp_Proposal SET purpose_id = ?, sprint_id = NULL WHERE task_id = ?",
                                (purpose_id, task_id),
                            )

                else:
                    # Insert new records
                    for task_id in task_ids:
                        cursor.execute(
                            "INSERT INTO Temp_Proposal (task_id, sprint_id, purpose_id) VALUES (?, ?, ?)",
                            (task_id, sprint_id, purpose_id),
                        )
                conn.commit()
            except Exception as e:
                conn.rollback()
                logger.error(
                    f"Error adding or updating proposal for sprint_id {sprint_id}, purpose_id {purpose_id}, task_ids {task_ids}: {e}"
                )
                raise

    def get_proposal_assignments(
        self, sprint_id: Optional[bool], purpose_id: Optional[bool]
    ):
        """Retrieve tasks that are assigned to sprints or purpose based on the requirement. If the spint is required, only return tasks whose sprint_id is not null. If the purpose is required, only return tasks whose purpose_id is not null."""

        conn = self.connection_factory()
        if conn:
            try:
                cursor = conn.cursor()
                if sprint_id and purpose_id:
                    cursor.execute(
                        "SELECT task_id, sprint_id, purpose_id FROM Temp_Proposal WHERE sprint_id IS NOT NULL AND purpose_id IS NOT NULL"
                    )
                elif sprint_id:
                    cursor.execute(
                        "SELECT task_id, sprint_id, purpose_id FROM Temp_Proposal WHERE sprint_id IS NOT NULL"
                    )
                elif purpose_id:
                    cursor.execute(
                        "SELECT task_id, sprint_id, purpose_id FROM Temp_Proposal WHERE purpose_id IS NOT NULL"
                    )
                else:
                    cursor.execute(
                        "SELECT task_id, sprint_id, purpose_id FROM Temp_Proposal"
                    )

                assignments = [
                    {
                        "task_id": row[0],
                        "sprint_id": row[1],
                        "purpose_id": row[2],
                    }
                    for row in cursor.fetchall()
                ]
                return assignments
            except Exception as e:
                logger.error(
                    f"Error retrieving proposal assignments for sprint_id {sprint_id}, purpose_id {purpose_id}: {e}"
                )
                raise
            finally:
                conn.close()
