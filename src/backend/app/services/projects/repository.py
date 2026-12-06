"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
import pandas as pd
from ...database.database_connection import get_db_connection
from ...schemas.project import ProjectMember, Project, AutoServiceStatus
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from typing import Optional

logger = logging.getLogger(__name__)

_PROJECT_UPDATE_COLUMNS = {
    "latest_extraction_time": "[latest_extraction_time]",
    "latest_summarization_time": "[latest_summarization_time]",
    "auto_summary_interval_minutes": "[auto_summary_interval_minutes]",
    "reminder_interval_minutes": "[reminder_interval_minutes]",
    "latest_reminder_time": "[latest_reminder_time]",
    "auto_extract_interval_minutes": "[auto_extract_interval_minutes]",
    "llm_cooldown_minutes": "[llm_cooldown_minutes]",
    "summarization_status": "[summarization_status]",
    "extraction_status": "[extraction_status]",
}
_PROJECT_MEMBER_UPDATE_COLUMNS = {
    "is_read_remind": "[is_read_remind]",
    "private_channel_id": "[private_channel_id]",
}


class ProjectRepository:
    """Database-backed persistence operations for projects and memberships."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    def update_project_record(
        self,
        cursor,
        updates: dict,
        *,
        project_id: int | None = None,
        server_id: str | None = None,
        project_ids: list[int] | None = None,
    ) -> bool:
        """Apply allowlisted Project-column updates with a precise project selector."""
        unknown_fields = updates.keys() - _PROJECT_UPDATE_COLUMNS.keys()
        if unknown_fields:
            raise ValueError(
                f"Unsupported Project update fields: {sorted(unknown_fields)}"
            )
        selectors = sum(
            selector is not None for selector in (project_id, server_id, project_ids)
        )
        if selectors != 1:
            raise ValueError("Provide exactly one Project selector.")
        if not updates or project_ids == []:
            return False

        fields = list(updates)
        set_clause = ", ".join(
            f"{_PROJECT_UPDATE_COLUMNS[field]} = ?" for field in fields
        )
        if project_id is not None:
            where_clause = "[id] = ?"
            selector_values = [project_id]
        elif server_id is not None:
            where_clause = "[server_id] = ?"
            selector_values = [server_id]
        else:
            placeholders = ", ".join("?" for _ in project_ids)
            where_clause = f"[id] IN ({placeholders})"
            selector_values = list(project_ids or [])

        cursor.execute(
            f"UPDATE [Project] SET {set_clause} WHERE {where_clause}",
            *(updates[field] for field in fields),
            *selector_values,
        )
        return cursor.rowcount != 0

    def update_project_member_record(
        self,
        cursor,
        updates: dict,
        *,
        user_id: int | None = None,
        project_id: int | None = None,
        project_ids: list[int] | None = None,
    ) -> bool:
        """Apply allowlisted Project_Member-column updates to selected memberships."""
        unknown_fields = updates.keys() - _PROJECT_MEMBER_UPDATE_COLUMNS.keys()
        if unknown_fields:
            raise ValueError(
                f"Unsupported Project_Member update fields: {sorted(unknown_fields)}"
            )
        if not updates:
            return False

        logger.info(
            "Updating Project_Member records with updates: %s, user_id: %s, project_id: %s, project_ids: %s",
            updates,
            user_id,
            project_id,
            project_ids,
        )
        conditions = []
        selector_values = []
        if user_id is not None:
            conditions.append("[user_id] = ?")
            selector_values.append(user_id)
        if project_id is not None:
            conditions.append("[project_id] = ?")
            selector_values.append(project_id)
        if project_ids is not None:
            if not project_ids:
                return False
            placeholders = ", ".join("?" for _ in project_ids)
            conditions.append(f"[project_id] IN ({placeholders})")
            selector_values.extend(project_ids)
        if not conditions:
            raise ValueError("At least one Project_Member selector is required.")

        fields = list(updates)
        set_clause = ", ".join(
            f"{_PROJECT_MEMBER_UPDATE_COLUMNS[field]} = ?" for field in fields
        )
        logger.info(
            "UPDATE [Project_Member] SET %s WHERE %s",
            set_clause,
            " AND ".join(conditions),
        )

        cursor.execute(
            f"UPDATE [Project_Member] SET {set_clause} WHERE {' AND '.join(conditions)}",
            *(updates[field] for field in fields),
            *selector_values,
        )
        return cursor.rowcount != 0

    def add_project_member(
        self, project_id: int, user_id: int, messaging_account_id: str, role: int
    ) -> bool:
        """Add a new member to a project."""
        conn = self.connection_factory()
        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO Project_Member (project_id, user_id, messaging_account_id, role_id) VALUES (?, ?, ?, ?)",
                    (project_id, user_id, messaging_account_id, role),
                )
                conn.commit()
                return cursor.rowcount > 0
            except Exception as e:
                logger.error(
                    f"Error adding member {user_id} to project {project_id}: {e}"
                )
                conn.rollback()
                return False
            finally:
                conn.close()

    def add_project(self, name: str, server_id: str, platform: str):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    INSERT INTO Project (name, server_id, platform)
                    VALUES (?, ?, ?)
                    SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                    (name, server_id, platform),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        f"Failed to insert project '{name}' into the database. No changes made."
                    )
                    return None

                row = cursor.fetchone()

                if row is None:
                    conn.rollback()
                    return None

                project_id = row[0]

                conn.commit()

                return project_id
            except Exception as e:
                conn.rollback()
                logger.error(f"Error adding project '{name}': {e}")
                return None
            finally:
                conn.close()

    def get_roles(self):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute("SELECT * FROM Role")
                roles = [{"id": row[0], "name": row[1]} for row in cursor.fetchall()]
                return roles
            except Exception as e:
                logger.error(f"Error retrieving roles: {e}")
            finally:
                conn.close()

    def get_project_id(self, server_id: str):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id FROM Project WHERE server_id = ?",
                    (server_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info(f"No project_id found for server_id: {server_id}")
                    return None
                project_id = row[0]
                return project_id
            except Exception as e:
                logger.error(
                    f"Error retrieving project_id for server_id {server_id}: {e}"
                )
            finally:
                conn.close()

    def get_project_members(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT pm.user_id, u.user_name, u.fullname, pm.messaging_account_id, pm.private_channel_id
                    FROM Project_Member pm
                    JOIN [User] u ON pm.user_id = u.id
                    WHERE pm.project_id = ?
                    """,
                    (project_id,),
                )
                members = [
                    {
                        "user_id": row[0],
                        "username": row[1],
                        "fullname": row[2],
                        "messaging_account_id": row[3],
                        "private_channel_id": row[4],
                    }
                    for row in cursor.fetchall()
                ]
                return members
            except Exception as e:
                logger.error(
                    f"Error retrieving project members with details for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_server_platform(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT platform FROM Project WHERE id = ?",
                    (project_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info(f"No platform found for project_id: {project_id}")
                    return None
                platform = row[0]
                return platform
            except Exception as e:
                logger.error(
                    f"Error retrieving platform for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_project_sprint_names(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT name FROM Sprint WHERE project_id = ?",
                    (project_id,),
                )
                sprints = [row[0] for row in cursor.fetchall()]
                return sprints
            except Exception as e:
                logger.error(
                    f"Error retrieving sprints for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_project_purpose_descriptions(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT description FROM Purpose WHERE project_id = ?",
                    (project_id,),
                )
                purposes = [row[0] for row in cursor.fetchall()]
                return purposes
            except Exception as e:
                logger.error(
                    f"Error retrieving purposes for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_server_id(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT server_id FROM Project WHERE id = ?",
                    (project_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info(f"No server_id found for project_id: {project_id}")
                    return None
                server_id = row[0]
                return server_id
            except Exception as e:
                logger.error(
                    f"Error retrieving server_id for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_projects(self, user_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT p.id, p.name, p.platform
                    FROM Project p
                    JOIN Project_Member pm ON p.id = pm.project_id
                    WHERE pm.user_id = ?
                    """,
                    (user_id,),
                )
                projects = [
                    {"id": row[0], "name": row[1], "platform": row[2]}
                    for row in cursor.fetchall()
                ]
                for project in projects:
                    project_id = project["id"]
                    cursor.execute(
                        "SELECT name FROM Sprint WHERE project_id = ?", (project_id,)
                    )
                    sprints = [row[0] for row in cursor.fetchall()]
                    project["sprints"] = sprints

                    cursor.execute(
                        "SELECT description FROM Purpose WHERE project_id = ?",
                        (project_id,),
                    )
                    purposes = [row[0] for row in cursor.fetchall()]
                    project["purposes"] = purposes
                return projects
            except Exception as e:
                logger.error(f"Error retrieving projects for user_id {user_id}: {e}")
            finally:
                conn.close()

    def get_managed_projects(self, user_id: int):
        # Step 1: Get all projects for the user
        projects = self.get_projects(user_id)

        # Step 2: Filter projects where the user has the "Manager" role
        managed_projects = []
        for project in projects:
            project_id = project["id"]
            role = self.get_role(user_id, project_id)
            if role.lower() == "manager":
                managed_projects.append(project)

        return managed_projects

    def get_role(self, user_id: int, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT r.name
                    FROM Role r
                    JOIN Project_Member pm ON r.id = pm.role_id
                    WHERE pm.user_id = ? AND pm.project_id = ?
                    """,
                    (user_id, project_id),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info(
                        f"No role found for user_id: {user_id} in project_id: {project_id}"
                    )
                    return None
                role_name = row[0]
                return role_name
            except Exception as e:
                logger.error(
                    f"Error retrieving role for user_id {user_id} in project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def check_project_existence(self, server_id: str):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT COUNT(*) FROM Project WHERE server_id = ?",
                    (server_id,),
                )
                count = cursor.fetchone()[0]
                exists = count > 0
                return exists
            except Exception as e:
                logger.error(
                    f"Error checking project existence for server_id {server_id}: {e}"
                )
            finally:
                conn.close()

    def get_manager_id(self, user_id: int, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT u.id
                    FROM [User] u
                    JOIN Project_Member pm ON u.id = pm.user_id
                    JOIN Role r ON pm.role_id = r.id
                    WHERE pm.project_id = ? AND r.name = 'Manager'
                    """,
                    (project_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    logger.info(f"No manager found for project_id: {project_id}")
                    return None
                manager_id = row[0]
                return manager_id
            except Exception as e:
                logger.error(
                    f"Error retrieving manager id for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def update_latest_extraction_time(self, server_id: str):
        conn = self.connection_factory()
        latest_extraction_time = pd.Timestamp.now(tz="UTC")
        if conn:
            try:
                cursor = conn.cursor()
                self.update_project_record(
                    cursor,
                    {"latest_extraction_time": latest_extraction_time},
                    server_id=server_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating latest extraction time for server_id {server_id}: {e}"
                )
            finally:
                conn.close()

    def update_latest_summarization_time(self, server_id: str):
        conn = self.connection_factory()
        latest_summarization_time = pd.Timestamp.now(tz="UTC")
        if conn:
            try:
                cursor = conn.cursor()
                self.update_project_record(
                    cursor,
                    {"latest_summarization_time": latest_summarization_time},
                    server_id=server_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating latest summarization time for server_id {server_id}: {e}"
                )
            finally:
                conn.close()

    def update_latest_reminder_time(self, server_id: str):
        logger.info("Updating latest reminder time for server_id: %s", server_id)
        conn = self.connection_factory()
        latest_reminder_time = pd.Timestamp.now(tz="UTC")
        if conn:
            try:
                cursor = conn.cursor()
                self.update_project_record(
                    cursor,
                    {"latest_reminder_time": latest_reminder_time},
                    server_id=server_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating latest reminder time for server_id {server_id}: {e}"
                )
            finally:
                conn.close()

    def check_sprint_existence(self, project_id: int, sprint_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT COUNT(*) FROM Sprint WHERE project_id = ? AND id = ?",
                    (project_id, sprint_id),
                )
                count = cursor.fetchone()[0]
                exists = count > 0
                return exists
            except Exception as e:
                logger.error(
                    f"Error checking sprint existence for project_id {project_id} and sprint_id {sprint_id}: {e}"
                )
            finally:
                conn.close()

    def check_purpose_existence(self, project_id: int, purpose_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT COUNT(*) FROM Purpose WHERE project_id = ? AND id = ?",
                    (project_id, purpose_id),
                )
                count = cursor.fetchone()[0]
                exists = count > 0
                return exists
            except Exception as e:
                logger.error(
                    f"Error checking purpose existence for project_id {project_id} and purpose_id {purpose_id}: {e}"
                )
            finally:
                conn.close()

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
                logger.error(
                    f"Error retrieving purposes for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_unread_project_ids(self, user_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT project_id FROM Project_Member WHERE user_id = ? AND is_read_remind = 0",
                    (user_id,),
                )
                unread_project_ids = [row[0] for row in cursor.fetchall()]
                return unread_project_ids
            except Exception as e:
                logger.error(
                    f"Error retrieving unread project ids for user_id {user_id}: {e}"
                )
            finally:
                conn.close()

    def mark_project_reminders_read(
        self, user_id: int, project_id: Optional[int] = None
    ):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                self.update_project_member_record(
                    cursor,
                    {"is_read_remind": 1},
                    user_id=user_id,
                    project_id=project_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error marking project reminders read for user_id {user_id} and project_id {project_id}: {e}"
                )
                conn.rollback()
            finally:
                conn.close()

    def get_project(self, project_id: int) -> Project | None:
        # Get all projects in database
        all_projects = self.get_all_projects()

        # Return the project with the matching project_id
        for project in all_projects:
            if project.id == project_id:
                return project
        return None

    def get_all_projects(self) -> list[Project] | None:
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id, name, server_id, platform, latest_summarization_time, latest_extraction_time, auto_summary_interval_minutes, auto_extract_interval_minutes, llm_cooldown_minutes, latest_reminder_time, reminder_interval_minutes, summarization_status, extraction_status, auto_summary_enabled, auto_extract_enabled FROM Project"
                )
                projects = [
                    Project(
                        id=row[0],
                        name=row[1],
                        server_id=row[2],
                        platform=row[3],
                        latest_summarization_time=(
                            row[4].isoformat() if row[4] else None
                        ),
                        latest_extraction_time=row[5].isoformat() if row[5] else None,
                        auto_summary_interval_minutes=row[6],
                        auto_extract_interval_minutes=row[7],
                        llm_cooldown_minutes=row[8],
                        latest_reminder_time=row[9].isoformat() if row[9] else None,
                        reminder_interval_minutes=row[10],
                        summarization_status=(
                            AutoServiceStatus(row[11]) if row[11] else None
                        ),
                        extraction_status=(
                            AutoServiceStatus(row[12]) if row[12] else None
                        ),
                        auto_summary_enabled=row[13],
                        auto_extract_enabled=row[14],
                    )
                    for row in cursor.fetchall()
                ]
                return projects
            except Exception as e:
                logger.error(f"Error retrieving all projects: {e}")
            finally:
                conn.close()

    def update_project_summarization_status(
        self, project_id: int, status: AutoServiceStatus
    ):
        conn = self.connection_factory()

        if conn:
            try:
                self.update_project_record(
                    conn.cursor(),
                    {"summarization_status": status.value},
                    project_id=project_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating summarization status for project_id {project_id}: {e}"
                )
                conn.rollback()
            finally:
                conn.close()

    def update_private_channel_id(
        self, user_id: int, project_id: int, private_channel_id: str
    ):
        conn = self.connection_factory()
        if conn:
            try:
                self.update_project_member_record(
                    conn.cursor(),
                    {"private_channel_id": private_channel_id},
                    user_id=user_id,
                    project_id=project_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating private_channel_id for user_id {user_id} and project_id {project_id}: {e}"
                )
                conn.rollback()
            finally:
                conn.close()

    def get_private_channel_ids(self, project_id: int) -> list[str] | None:
        # Step 1: Get all project members for the given project_id
        members = self.get_project_members(project_id)

        # Step 2: Extract private_channel_id for each member
        private_channel_ids = [
            member["private_channel_id"]
            for member in members
            if member["private_channel_id"]
        ]

        return private_channel_ids
