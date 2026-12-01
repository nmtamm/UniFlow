"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from ...database.database_connection import get_db_connection
from ...schemas.project import ProjectMember

logger = logging.getLogger(__name__)
from ..messaging.repository import delete_temp_discord_servers, delete_temp_telegram_groups

_PROJECT_UPDATE_COLUMNS = {
    "latest_extraction_time": "[latest_extraction_time]",
    "latest_summarization_time": "[latest_summarization_time]",
    "auto_summary_interval_minutes": "[auto_summary_interval_minutes]",
    "reminder_interval_minutes": "[reminder_interval_minutes]",
    "latest_reminder_time": "[latest_reminder_time]",
}
_PROJECT_MEMBER_UPDATE_COLUMNS = {"is_read_remind": "[is_read_remind]"}


def update_project_record(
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
        raise ValueError(f"Unsupported Project update fields: {sorted(unknown_fields)}")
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
    cursor.execute(
        f"UPDATE [Project_Member] SET {set_clause} WHERE {' AND '.join(conditions)}",
        *(updates[field] for field in fields),
        *selector_values,
    )
    return cursor.rowcount != 0


def add_project(name: str, server_id: str, platform: str, members: list[ProjectMember]):
    conn = get_db_connection()

    if conn:
        try:
            refined_members = []
            manager_id = None
            for member in members:

                print(
                    f"Member: user_name={member.user_name}, messaging_account_id={member.messaging_account_id}, role={member.role}"
                )

                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id FROM [User] WHERE user_name = ?", member.user_name
                )
                row = cursor.fetchone()
                if row is None:
                    raise ValueError(
                        f"User '{member.user_name}' not found in the database."
                    )
                user_id = row[0]
                print(f"User ID for '{member.user_name}': {user_id}")
                refined_members.append(
                    {
                        "user_id": user_id,
                        "messaging_account_id": member.messaging_account_id,
                        "role": member.role,
                    }
                )

            if platform.lower() not in ["discord", "telegram"]:
                raise ValueError("Invalid platform. Must be 'discord' or 'telegram'.")
            platform = platform.lower().capitalize()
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
                return False
            project_id = cursor.fetchone()[0]
            conn.commit()
            logger.info(f"Project '{name}' added successfully.")

            for member in refined_members:
                cursor.execute(
                    "INSERT INTO Project_Member (project_id, user_id, messaging_account_id, role_id) VALUES (?, ?, ?, ?)",
                    (
                        project_id,
                        member["user_id"],
                        member["messaging_account_id"],
                        member["role"],
                    ),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        f"Failed to insert member {member['user_id']} into Project_Member for project '{name}'. No changes made."
                    )
                    return False
            conn.commit()
            logger.info(f"Project members for project '{name}' added successfully.")

            # Delete temporary Discord servers after adding the project
            if platform == "Discord":
                # Get manager id
                manager_id = None
                for member in refined_members:
                    if member["role"] == 1:
                        manager_id = member["user_id"]
                        break
                if manager_id is None:
                    raise ValueError("No manager found in the project members.")

                success = delete_temp_discord_servers(manager_id)
                if not success:
                    logger.warning(
                        f"No temporary Discord servers found for manager_id {manager_id}. No changes made."
                    )
                    return False

            elif platform == "Telegram":
                success = delete_temp_telegram_groups(server_id)
                if not success:
                    logger.warning(
                        f"No temporary Telegram groups found for chat_id {server_id}. No changes made."
                    )
                    return False

            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error adding project '{name}': {e}")
        finally:
            conn.close()

def get_roles():
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM Role")
            roles = [{"id": row[0], "name": row[1]} for row in cursor.fetchall()]
            logger.info(f"Roles retrieved successfully: {roles}")
            return roles
        except Exception as e:
            logger.error(f"Error retrieving roles: {e}")
        finally:
            conn.close()

def get_project_id(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving project_id for server_id: {server_id}")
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
            logger.info(
                f"project_id retrieved successfully for server_id {server_id}: {project_id}"
            )
            return project_id
        except Exception as e:
            logger.error(f"Error retrieving project_id for server_id {server_id}: {e}")
        finally:
            conn.close()

def get_project_members(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Retrieving project members with details for project_id: {project_id}"
            )
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT pm.user_id, u.user_name, u.fullname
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
                }
                for row in cursor.fetchall()
            ]
            logger.info(
                f"Project members with details retrieved successfully for project_id {project_id}: {members}"
            )
            return members
        except Exception as e:
            logger.error(
                f"Error retrieving project members with details for project_id {project_id}: {e}"
            )
        finally:
            conn.close()

def get_server_platform(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving platform for project_id: {project_id}")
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
            logger.info(
                f"Platform retrieved successfully for project_id {project_id}: {platform}"
            )
            return platform
        except Exception as e:
            logger.error(f"Error retrieving platform for project_id {project_id}: {e}")
        finally:
            conn.close()

def get_project_sprint_names(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving sprints for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT name FROM Sprint WHERE project_id = ?",
                (project_id,),
            )
            sprints = [row[0] for row in cursor.fetchall()]
            logger.info(
                f"Sprints retrieved successfully for project_id {project_id}: {sprints}"
            )
            return sprints
        except Exception as e:
            logger.error(f"Error retrieving sprints for project_id {project_id}: {e}")
        finally:
            conn.close()

def get_project_purpose_descriptions(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving purposes for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT description FROM Purpose WHERE project_id = ?",
                (project_id,),
            )
            purposes = [row[0] for row in cursor.fetchall()]
            logger.info(
                f"Purposes retrieved successfully for project_id {project_id}: {purposes}"
            )
            return purposes
        except Exception as e:
            logger.error(f"Error retrieving purposes for project_id {project_id}: {e}")
        finally:
            conn.close()

def get_server_id(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving server_id for project_id: {project_id}")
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
            logger.info(
                f"server_id retrieved successfully for project_id {project_id}: {server_id}"
            )
            return server_id
        except Exception as e:
            logger.error(f"Error retrieving server_id for project_id {project_id}: {e}")
        finally:
            conn.close()

def get_projects(user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving projects for user_id: {user_id}")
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
            logger.info(
                f"Projects retrieved successfully for user_id {user_id}: {projects}"
            )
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

def get_role(user_id: int, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Retrieving role for user_id: {user_id} in project_id: {project_id}"
            )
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
            logger.info(
                f"Role retrieved successfully for user_id {user_id} in project_id {project_id}: {role_name}"
            )
            return role_name
        except Exception as e:
            logger.error(
                f"Error retrieving role for user_id {user_id} in project_id {project_id}: {e}"
            )
        finally:
            conn.close()

def check_project_existence(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Checking existence of project with server_id: {server_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT COUNT(*) FROM Project WHERE server_id = ?",
                (server_id,),
            )
            count = cursor.fetchone()[0]
            exists = count > 0
            logger.info(
                f"Project existence check for server_id {server_id}: {'exists' if exists else 'does not exist'}"
            )
            return exists
        except Exception as e:
            logger.error(f"Error checking project existence for server_id {server_id}: {e}")
        finally:
            conn.close()

def get_manager_id(user_id: int, project_id: int):
    conn = get_db_connection()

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
