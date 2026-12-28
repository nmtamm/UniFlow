"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from contextlib import contextmanager
from datetime import datetime, timezone
import pyodbc
from ...database.database_connection import get_db_connection
from ...schemas.project import ProjectMember, Project, AutoServiceStatus
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from ...utils.datetime import to_utc_isoformat
from typing import Optional

from ..ai.feature import project_byo_enabled
from .ai_policy import AI_INTERVALS, AUTOMATIONS, shared_settings

logger = logging.getLogger(__name__)

_PROJECT_UPDATE_COLUMNS = {
    "name": "[name]",
    "latest_summarization_time": "[latest_summarization_time]",
    "latest_extraction_time": "[latest_extraction_time]",
    "auto_summary_interval_minutes": "[auto_summary_interval_minutes]",
    "auto_extract_interval_minutes": "[auto_extract_interval_minutes]",
    "llm_cooldown_minutes": "[llm_cooldown_minutes]",
    "max_messages_per_llm_run": "[max_messages_per_llm_run]",
    "latest_reminder_time": "[latest_reminder_time]",
    "reminder_interval_minutes": "[reminder_interval_minutes]",
    "auto_summary_enabled": "[auto_summary_enabled]",
    "auto_extract_enabled": "[auto_extract_enabled]",
    "summarization_status": "[summarization_status]",
    "extraction_status": "[extraction_status]",
    "server_id": "[server_id]",
}
_PROJECT_MEMBER_UPDATE_COLUMNS = {
    "is_read_remind": "[is_read_remind]",
    "private_channel_id": "[private_channel_id]",
}

# An invitation has no row of its own: the recipient's Project_Member row says how it stands.
# Declining deletes that row, and removing a member also deletes their invitations, so an
# invitation without a row was declined, and so was every one sent before the latest.
# Expects the aliases n (Notification), nu (Notification_User) and pm (Project_Member).
INVITATION_STATUS_SQL = """CASE
                        WHEN pm.[user_id] IS NULL OR EXISTS (
                            SELECT 1 FROM [Notification] later
                            JOIN [Notification_User] later_user
                                ON later_user.[notification_id] = later.[id]
                            WHERE later.[event] = 'project_invitation'
                              AND later.[id] > n.[id]
                              AND later.[project_id] = n.[project_id]
                              AND later_user.[user_id] = nu.[user_id]
                        ) THEN 'declined'
                        WHEN pm.[pending_accept] = 1 THEN 'pending'
                        ELSE 'accepted'
                    END"""


from ...error.project import ProjectSettingsError


class ProjectRepository:
    """Database-backed persistence operations for projects and memberships."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    @contextmanager
    def settings_connection(self, transactional: bool = False):
        conn = self.connection_factory()
        if conn is None:
            raise ProjectSettingsError(503, "Database is unavailable.")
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

    @staticmethod
    def _require_project_manager(cursor, project_id: int, user_id: int) -> None:
        cursor.execute(
            """
            SELECT p.[id], r.[name]
            FROM [Project] p
            LEFT JOIN [Project_Member] pm
                ON pm.[project_id] = p.[id] AND pm.[user_id] = ?
            LEFT JOIN [Role] r ON r.[id] = pm.[role_id]
            WHERE p.[id] = ?
            """,
            user_id,
            project_id,
        )
        row = cursor.fetchone()
        if row is None:
            raise ProjectSettingsError(404, "Project not found.")
        if row[1] is None or row[1].strip().lower() != "manager":
            raise ProjectSettingsError(403, "You do not manage this project.")

    @staticmethod
    def _read_project_settings(cursor, project_id: int) -> dict | None:
        cursor.execute(
            """
            SELECT p.[id], p.[name], p.[server_id], p.[platform],
                p.[auto_extract_enabled], p.[auto_extract_interval_minutes],
                p.[auto_summary_enabled], p.[auto_summary_interval_minutes],
                p.[max_messages_per_llm_run], p.[llm_cooldown_minutes],
                p.[reminder_interval_minutes],
                (SELECT COUNT(*) FROM [Project_Member] pm
                    WHERE pm.[project_id] = p.[id] AND pm.[pending_accept] = 0) AS [member_count]
            FROM [Project] p
            WHERE p.[id] = ?
            """,
            project_id,
        )
        row = cursor.fetchone()
        if row is None:
            return None
        return {
            "project_id": row[0],
            "name": row[1],
            "server_id": row[2],
            "platform": row[3],
            "channel": None,
            "auto_extract_enabled": bool(row[4]),
            "auto_extract_interval_minutes": row[5],
            "auto_summary_enabled": bool(row[6]),
            "auto_summary_interval_minutes": row[7],
            "max_messages_per_llm_run": row[8],
            "llm_cooldown_minutes": row[9],
            "reminder_interval_minutes": row[10],
            "member_count": row[11],
        }

    def get_settings(self, project_id: int, user_id: int) -> dict:
        with self.settings_connection() as conn:
            cursor = conn.cursor()
            self._require_project_manager(cursor, project_id, user_id)
            settings = self._read_project_settings(cursor, project_id)
            if settings is None:
                raise ProjectSettingsError(404, "Project not found.")
            return settings

    @staticmethod
    def lock_ai_policy(cursor, project_id: int):
        cursor.execute(
            "SELECT ai_limits_unlocked, ai_key_revision FROM Project WITH (UPDLOCK, HOLDLOCK) WHERE id = ?",
            project_id,
        )
        row = cursor.fetchone()
        if row is None:
            raise ProjectSettingsError(404, "Project not found.")
        return bool(row[0]), row[1]

    def reset_ai_policy(self, cursor, project_id: int) -> None:
        settings = self._read_project_settings(cursor, project_id)
        if settings is None:
            raise ProjectSettingsError(404, "Project not found.")
        adjusted = shared_settings(settings)
        cursor.execute(
            """
            UPDATE Project SET ai_limits_unlocked = 0, auto_summary_interval_minutes = ?,
                auto_extract_interval_minutes = ?, llm_cooldown_minutes = ?, max_messages_per_llm_run = ?
            WHERE id = ?
            """,
            adjusted["auto_summary_interval_minutes"],
            adjusted["auto_extract_interval_minutes"],
            adjusted["llm_cooldown_minutes"],
            adjusted["max_messages_per_llm_run"],
            project_id,
        )

    def update_settings(self, project_id: int, user_id: int, updates: dict) -> dict:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            unlocked, _ = (
                self.lock_ai_policy(cursor, project_id)
                if project_byo_enabled()
                else (False, 0)
            )
            self._require_project_manager(cursor, project_id, user_id)

            if set(updates).intersection(AI_INTERVALS) or any(
                enabled in updates for enabled, _ in AUTOMATIONS
            ):
                current = self._read_project_settings(cursor, project_id)
                merged = {**current, **updates}
                if not unlocked and any(merged[name] < 30 for name in AI_INTERVALS):
                    raise ProjectSettingsError(
                        422,
                        "Shared AI limits require at least 30 minutes.",
                        code="ai_limits_locked",
                    )
                for enabled, interval in AUTOMATIONS:
                    if (
                        project_byo_enabled()
                        and merged[enabled]
                        and merged["llm_cooldown_minutes"] > merged[interval]
                    ):
                        raise ProjectSettingsError(
                            422,
                            f"LLM cooldown cannot exceed {interval} while the automation is enabled.",
                            code="llm_cooldown_above_interval",
                        )

            if "name" in updates:
                cursor.execute(
                    """
                    SELECT TOP 1 p.[id]
                    FROM [Project] p WITH (UPDLOCK, HOLDLOCK)
                    JOIN [Project_Member] pm ON pm.[project_id] = p.[id]
                    JOIN [Role] r ON r.[id] = pm.[role_id]
                    WHERE pm.[user_id] = ? AND p.[id] <> ?
                        AND LOWER(LTRIM(RTRIM(p.[name]))) = LOWER(?)
                        AND LOWER(r.[name]) = 'manager'
                    """,
                    user_id,
                    project_id,
                    updates["name"],
                )
                if cursor.fetchone() is not None:
                    raise ProjectSettingsError(
                        409,
                        "A project with this name already exists in your managed projects.",
                        code="project_name_conflict",
                    )

            fields = list(updates)
            if fields:
                assignments = ", ".join(
                    f"{_PROJECT_UPDATE_COLUMNS[field]} = ?" for field in fields
                )
                cursor.execute(
                    f"UPDATE [Project] SET {assignments} WHERE [id] = ?",
                    *(updates[field] for field in fields),
                    project_id,
                )

            settings = self._read_project_settings(cursor, project_id)
            if settings is None:
                raise ProjectSettingsError(404, "Project not found.")
            return settings

    @staticmethod
    def _resolve_user(cursor, username: str):
        cursor.execute(
            """
            SELECT [id], [user_name], [fullname] FROM [User]
            WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?
            """,
            username,
        )
        user = cursor.fetchone()
        if user is None:
            raise ProjectSettingsError(404, f"Username '{username}' not found.")
        return user

    @staticmethod
    def _member_role(cursor) -> int:
        cursor.execute("SELECT [id] FROM [Role] WHERE LOWER([name]) = 'member'")
        role = cursor.fetchone()
        if role is None:
            raise ProjectSettingsError(500, "The member role is not configured.")
        return role[0]

    def create_project_with_invitations(
        self,
        name: str,
        server_id: str,
        platform: str,
        creator_id: int,
        members: list[ProjectMember],
    ) -> None:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT [id], [name] FROM [Role]")
            roles = {row[0]: row[1].strip().lower() for row in cursor.fetchall()}
            manager = None
            invitees = []
            for member in members:
                user = self._resolve_user(cursor, member.user_name)
                role = roles.get(member.role)
                if role == "manager" and user[0] == creator_id and manager is None:
                    manager = member
                elif role == "member" and user[0] != creator_id:
                    invitees.append((user, member.messaging_account_id))
                else:
                    raise ProjectSettingsError(
                        400,
                        "Assign yourself as the only manager and invite others as members.",
                    )
            if manager is None:
                raise ProjectSettingsError(
                    400, "Assign yourself as the project manager."
                )
            if invitees and "member" not in roles.values():
                raise ProjectSettingsError(500, "The member role is not configured.")
            cursor.execute(
                "SELECT [id] FROM [Project] WITH (UPDLOCK, HOLDLOCK) WHERE [server_id] = ?",
                server_id,
            )
            if cursor.fetchone() is not None:
                raise ProjectSettingsError(409, "This server already has a project.")
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO [Project] ([name], [server_id], [platform]) VALUES (?, ?, ?);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                name,
                server_id,
                platform,
            )
            project_id = cursor.fetchone()[0]
            cursor.execute(
                """
                INSERT INTO [Project_Member]
                    ([project_id], [user_id], [messaging_account_id], [role_id], [pending_accept])
                VALUES (?, ?, ?, ?, 0)
                """,
                project_id,
                creator_id,
                manager.messaging_account_id,
                manager.role,
            )
            self._invite_members(cursor, project_id, creator_id, invitees)

    @staticmethod
    def _check_available(
        cursor, project_id: int, user_id: int, account_id: str
    ) -> None:
        cursor.execute(
            """
            SELECT TOP 1 [pending_accept] FROM [Project_Member] WITH (UPDLOCK, HOLDLOCK)
            WHERE [project_id] = ? AND ([user_id] = ? OR [messaging_account_id] = ?)
            ORDER BY [pending_accept]
            """,
            project_id,
            user_id,
            account_id,
        )
        row = cursor.fetchone()
        if row is None:
            return
        if row[0]:
            raise ProjectSettingsError(
                409,
                "This user or messaging account already has a pending invitation.",
                code="already_invited",
            )
        raise ProjectSettingsError(
            409,
            "This user or messaging account is already a member.",
            code="already_member",
        )

    def _invite_members(
        self, cursor, project_id: int, inviter_id: int, invitees: list
    ) -> list[dict]:
        """Store each invitee as a pending member and notify them."""
        invited = []
        role_id = self._member_role(cursor) if invitees else None
        for user, account_id in invitees:
            self._check_available(cursor, project_id, user[0], account_id)
            cursor.execute(
                """
                INSERT INTO [Project_Member]
                    ([project_id], [user_id], [messaging_account_id], [role_id], [pending_accept])
                VALUES (?, ?, ?, ?, 1)
                """,
                project_id,
                user[0],
                account_id,
                role_id,
            )
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO [Notification] ([project_id], [event], [content])
                SELECT p.[id], 'project_invitation', CONCAT(u.[user_name], ' invited you to join ', p.[name], ' as a member.')
                FROM [Project] p CROSS JOIN [User] u
                WHERE p.[id] = ? AND u.[id] = ?;
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                project_id,
                inviter_id,
            )
            notification_id = cursor.fetchone()[0]
            cursor.execute(
                "INSERT INTO [Notification_User] ([notification_id], [user_id]) VALUES (?, ?)",
                notification_id,
                user[0],
            )
            invited.append(
                {
                    "user_id": user[0],
                    "username": user[1],
                    "fullname": user[2],
                    "messaging_account_id": account_id,
                    "role": "member",
                }
            )
        return invited

    def add_managed_project_member(
        self, project_id: int, user_id: int, username: str, messaging_account_id: str
    ) -> dict:
        return self.add_managed_project_members(
            project_id,
            user_id,
            [{"username": username, "messaging_account_id": messaging_account_id}],
        )[0]

    def add_managed_project_members(
        self, project_id: int, user_id: int, members: list[dict]
    ) -> list[dict]:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            self._require_project_manager(cursor, project_id, user_id)
            invitees = [
                (
                    self._resolve_user(cursor, member["username"]),
                    member["messaging_account_id"],
                )
                for member in members
            ]
            return self._invite_members(cursor, project_id, user_id, invitees)

    def list_pending_invitations(self, project_id: int, user_id: int) -> list[dict]:
        with self.settings_connection() as conn:
            cursor = conn.cursor()
            self._require_project_manager(cursor, project_id, user_id)
            cursor.execute(
                """
                SELECT u.[id], u.[user_name], u.[fullname], pm.[messaging_account_id]
                FROM [Project_Member] pm JOIN [User] u ON u.[id] = pm.[user_id]
                WHERE pm.[project_id] = ? AND pm.[pending_accept] = 1
                ORDER BY u.[user_name]
                """,
                project_id,
            )
            return [
                {
                    "user_id": row[0],
                    "username": row[1],
                    "fullname": row[2],
                    "messaging_account_id": row[3],
                    "role": "member",
                }
                for row in cursor.fetchall()
            ]

    def respond_to_invitation(
        self, user_id: int, project_id: int, decision: str
    ) -> str:
        """Answer the person's latest invitation to a project."""
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                f"""
                SELECT TOP 1 {INVITATION_STATUS_SQL}
                FROM [Notification] n
                JOIN [Notification_User] nu ON nu.[notification_id] = n.[id]
                LEFT JOIN [Project_Member] pm WITH (UPDLOCK, HOLDLOCK)
                    ON pm.[project_id] = n.[project_id] AND pm.[user_id] = nu.[user_id]
                WHERE n.[project_id] = ? AND nu.[user_id] = ? AND n.[event] = 'project_invitation'
                ORDER BY n.[id] DESC
                """,
                project_id,
                user_id,
            )
            invitation = cursor.fetchone()
            if invitation is None:
                raise ProjectSettingsError(404, "Invitation not found.")
            current = invitation[0]
            result = "accepted" if decision == "accept" else "declined"
            if current == result:
                return result
            if current != "pending":
                raise ProjectSettingsError(
                    409, "This invitation has already been answered."
                )
            # Deleting a membership deletes its tasks, so only a pending row may go.
            action = (
                "UPDATE [Project_Member] SET [pending_accept] = 0"
                if result == "accepted"
                else "DELETE FROM [Project_Member]"
            )
            cursor.execute(
                f"{action} WHERE [project_id] = ? AND [user_id] = ? AND [pending_accept] = 1",
                project_id,
                user_id,
            )
            cursor.execute(
                """
                UPDATE [Notification_User] SET [status] = 'read'
                WHERE [user_id] = ? AND [notification_id] IN (
                    SELECT [id] FROM [Notification]
                    WHERE [project_id] = ? AND [event] = 'project_invitation'
                )
                """,
                user_id,
                project_id,
            )
            return result

    def remove_managed_project_member(
        self, project_id: int, user_id: int, target_user_id: int
    ) -> None:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            self._require_project_manager(cursor, project_id, user_id)
            cursor.execute(
                """
                SELECT r.[name]
                FROM [Project_Member] pm WITH (UPDLOCK, HOLDLOCK)
                JOIN [Role] r ON r.[id] = pm.[role_id]
                WHERE pm.[project_id] = ? AND pm.[user_id] = ? AND pm.[pending_accept] = 0
                """,
                project_id,
                target_user_id,
            )
            membership = cursor.fetchone()
            if membership is None:
                raise ProjectSettingsError(404, "Project member not found.")
            if membership[0].strip().lower() == "manager":
                raise ProjectSettingsError(409, "A project manager cannot be removed.")

            cursor.execute(
                "DELETE FROM [Project_Member] WHERE [project_id] = ? AND [user_id] = ?",
                project_id,
                target_user_id,
            )
            # Without the membership, INVITATION_STATUS_SQL would call these declined.
            cursor.execute(
                """
                DELETE FROM [Notification]
                WHERE [project_id] = ? AND [event] = 'project_invitation' AND [id] IN (
                    SELECT [notification_id] FROM [Notification_User] WHERE [user_id] = ?
                )
                """,
                project_id,
                target_user_id,
            )

    def delete_managed_project(self, project_id: int, user_id: int) -> None:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT p.[id], r.[name]
                FROM [Project] p WITH (UPDLOCK, HOLDLOCK)
                LEFT JOIN [Project_Member] pm WITH (UPDLOCK, HOLDLOCK)
                    ON pm.[project_id] = p.[id] AND pm.[user_id] = ?
                LEFT JOIN [Role] r ON r.[id] = pm.[role_id]
                WHERE p.[id] = ?
                """,
                user_id,
                project_id,
            )
            row = cursor.fetchone()
            if row is None:
                raise ProjectSettingsError(404, "Project not found.")
            if row[1] is None or row[1].strip().lower() != "manager":
                raise ProjectSettingsError(403, "You do not manage this project.")

            try:
                cursor.execute("DELETE FROM [Project] WHERE [id] = ?", project_id)
            except pyodbc.IntegrityError as exc:
                raise ProjectSettingsError(
                    409, "The project has related data that cannot be deleted yet."
                ) from exc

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
                    "INSERT INTO Project_Member (project_id, user_id, messaging_account_id, role_id, pending_accept) VALUES (?, ?, ?, ?, 0)",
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
                    SELECT pm.user_id, u.user_name, u.fullname, pm.messaging_account_id, pm.private_channel_id, r.name
                    FROM Project_Member pm
                    JOIN [User] u ON pm.user_id = u.id
                    JOIN Role r ON pm.role_id = r.id
                    WHERE pm.project_id = ? AND pm.pending_accept = 0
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
                        "role": row[5],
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

    def get_pending_project_members(self, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT pm.user_id, u.user_name, u.fullname, pm.messaging_account_id, pm.private_channel_id, r.name
                    FROM Project_Member pm
                    JOIN [User] u ON pm.user_id = u.id
                    JOIN Role r ON pm.role_id = r.id
                    WHERE pm.project_id = ? AND pm.pending_accept = 1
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
                        "role": row[5],
                    }
                    for row in cursor.fetchall()
                ]
                return members
            except Exception as e:
                logger.error(
                    f"Error retrieving pending project members for project_id {project_id}: {e}"
                )
            finally:
                conn.close()

    def get_projects(self, user_id: int) -> list[dict]:
        conn = self.connection_factory()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT p.id, p.name, p.platform
                    FROM Project p
                    JOIN Project_Member pm ON p.id = pm.project_id
                    WHERE pm.user_id = ? AND pm.pending_accept = 0
                    """,
                    (user_id,),
                )
                projects = [
                    {
                        "id": row[0],
                        "name": row[1],
                        "platform": row[2],
                        "sprints": [],
                        "purposes": [],
                    }
                    for row in cursor.fetchall()
                ]

                if not projects:
                    return []

                # project_map = {p["id"]: p for p in projects}
                # placeholders = ",".join("?" for _ in project_map)
                # project_ids = list(project_map.keys())

                # # Fetch all sprints in 1 query instead of N queries
                # cursor.execute(
                #     f"SELECT project_id, name FROM Sprint WHERE project_id IN ({placeholders})",
                #     project_ids,
                # )
                # for proj_id, name in cursor.fetchall():
                #     project_map[proj_id]["sprints"].append(name)

                # # Fetch all purposes in 1 query instead of N queries
                # cursor.execute(
                #     f"SELECT project_id, description FROM Purpose WHERE project_id IN ({placeholders})",
                #     project_ids,
                # )
                # for proj_id, desc in cursor.fetchall():
                #     project_map[proj_id]["purposes"].append(desc)

                return projects
        except Exception as e:
            logger.error(f"Error retrieving projects for user_id {user_id}: {e}")
            raise  # Re-raise so FastAPI handles the error cleanly instead of returning None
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
                    WHERE pm.user_id = ? AND pm.project_id = ? AND pm.pending_accept = 0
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
        latest_extraction_time = datetime.now(timezone.utc).replace(tzinfo=None)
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
        latest_summarization_time = datetime.now(timezone.utc).replace(tzinfo=None)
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
        latest_reminder_time = datetime.now(timezone.utc).replace(tzinfo=None)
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

    def get_unread_project_ids(self, user_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT project_id FROM Project_Member WHERE user_id = ? AND is_read_remind = 0 AND pending_accept = 0",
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
                    "SELECT id, name, server_id, platform, latest_summarization_time, latest_extraction_time, auto_summary_interval_minutes, auto_extract_interval_minutes, llm_cooldown_minutes, latest_reminder_time, reminder_interval_minutes, summarization_status, extraction_status, auto_summary_enabled, auto_extract_enabled, max_messages_per_llm_run FROM Project"
                )
                projects = [
                    Project(
                        id=row[0],
                        name=row[1],
                        server_id=row[2],
                        platform=row[3],
                        latest_summarization_time=to_utc_isoformat(row[4]),
                        latest_extraction_time=to_utc_isoformat(row[5]),
                        auto_summary_interval_minutes=row[6],
                        auto_extract_interval_minutes=row[7],
                        llm_cooldown_minutes=row[8],
                        latest_reminder_time=to_utc_isoformat(row[9]),
                        reminder_interval_minutes=row[10],
                        summarization_status=(
                            AutoServiceStatus(row[11]) if row[11] else None
                        ),
                        extraction_status=(
                            AutoServiceStatus(row[12]) if row[12] else None
                        ),
                        auto_summary_enabled=row[13],
                        auto_extract_enabled=row[14],
                        max_messages_per_llm_run=row[15],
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

    def update_project_extraction_status(
        self, project_id: int, status: AutoServiceStatus
    ):
        conn = self.connection_factory()

        if conn:
            try:
                self.update_project_record(
                    conn.cursor(),
                    {"extraction_status": status.value},
                    project_id=project_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating extraction status for project_id {project_id}: {e}"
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

    def update_server_id(self, old_server_id: str, new_server_id: str):
        conn = self.connection_factory()
        if conn:
            try:
                self.update_project_record(
                    conn.cursor(),
                    {"server_id": new_server_id},
                    server_id=old_server_id,
                )
                conn.commit()
            except Exception as e:
                logger.error(
                    f"Error updating server_id from {old_server_id} to {new_server_id}: {e}"
                )
                conn.rollback()
            finally:
                conn.close()
