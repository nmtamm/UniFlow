"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from datetime import timezone

from ...database.database_connection import get_db_connection
from ...schemas.notification import Notification
from ...utils.datetime import to_utc_isoformat
from ..projects.repository import INVITATION_STATUS_SQL

logger = logging.getLogger(__name__)


class NotificationRepository:
    """Database-backed persistence operations for notifications."""

    _NOTIFICATION_USER_UPDATE_COLUMNS = {"status": "[status]"}

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    def update_notification_user_records(
        self, cursor, user_id: int, project_id: int, updates: dict
    ) -> bool:
        """Apply allowlisted Notification_User updates for a user's project notifications."""
        unknown_fields = updates.keys() - self._NOTIFICATION_USER_UPDATE_COLUMNS.keys()
        if unknown_fields:
            raise ValueError(
                f"Unsupported Notification_User update fields: {sorted(unknown_fields)}"
            )
        if not updates:
            return False

        fields = list(updates)
        set_clause = ", ".join(
            f"{self._NOTIFICATION_USER_UPDATE_COLUMNS[field]} = ?" for field in fields
        )
        cursor.execute(
            f"""
            UPDATE [Notification_User]
            SET {set_clause}
            WHERE [user_id] = ? AND [notification_id] IN (
                SELECT [id] FROM [Notification] WHERE [project_id] = ?
            )
            """,
            *(updates[field] for field in fields),
            user_id,
            project_id,
        )
        return cursor.rowcount != 0

    def get_notifications(self, user_id: int, projects: list[dict]):
        conn = self.connection_factory()
        projects_by_id = {project["id"]: project for project in projects}

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    f"""
                    SELECT
                        nu.notification_id,
                        n.content,
                        n.date,
                        n.project_id,
                        n.task_id,
                        n.event,
                        nu.status,
                        t.title,
                        t.due_date,
                        t.status,
                        af.id AS feedback_id,
                        af.reason AS feedback_reason,
                        {INVITATION_STATUS_SQL} AS invitation_status,
                        inviter.user_id AS inviter_id
                    FROM Notification_User nu
                    JOIN Notification n
                        ON nu.notification_id = n.id
                    LEFT JOIN [Task] t
                        ON n.task_id = t.id
                    LEFT JOIN [Project_Member] pm
                        ON n.event = 'project_invitation'
                        AND pm.project_id = n.project_id AND pm.user_id = nu.user_id
                    OUTER APPLY (
                        -- Only the project's manager can invite.
                        SELECT TOP 1 m.user_id
                        FROM [Project_Member] m
                        JOIN [Role] r ON r.id = m.role_id
                        WHERE n.event = 'project_invitation'
                          AND m.project_id = n.project_id AND LOWER(r.name) = 'manager'
                    ) inviter
                    OUTER APPLY (
                        SELECT TOP 1 af.id, af.reason
                        FROM Feedback af
                        WHERE af.task_id = n.task_id
                        ORDER BY af.id DESC
                    ) af
                    WHERE nu.user_id = ?
                    """,
                    (user_id,),
                )

                notifications = []
                for row in cursor.fetchall():
                    unread = row[6] == "unread"
                    task_status = row[9] if row[9] else "unknown"
                    feedback_id = (
                        row[10]
                        if row[5] == "feedback" or task_status == "pending-accept"
                        else None
                    )
                    kind = "feedback" if row[5] == "feedback" else "task"
                    manager_id = (
                        projects_by_id[row[3]]["manager_id"]
                        if row[3] in projects_by_id
                        else None
                    )
                    invitation_status = None
                    if row[5] == "project_invitation":
                        kind = "project_invitation"
                        invitation_status = row[12]
                        manager_id = row[13]

                    notification = Notification(
                        invitation_status=invitation_status,
                        id=row[0],
                        user_id=user_id,
                        project_id=row[3],
                        task_id=row[4],
                        created_at=(
                            row[2]
                            .replace(tzinfo=timezone.utc)
                            .isoformat()
                            .replace("+00:00", "Z")
                            if row[2]
                            else None
                        ),
                        unread=unread,
                        task_title=row[7],
                        due_date=to_utc_isoformat(row[8]),
                        kind=kind,
                        event=row[5],
                        actor_id=manager_id,
                        note=row[1],
                        feedback_id=feedback_id,
                        feedback_reason=row[11],
                    )
                    notifications.append(notification)
                return notifications
            except Exception as e:
                logger.error(
                    f"Error retrieving notifications for user_id {user_id}: {e}"
                )
                raise
            finally:
                conn.close()

        return []

    def mark_all_notifications_read(self, user_id: int, project_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                updated = self.update_notification_user_records(
                    cursor, user_id, project_id, {"status": "read"}
                )
                if not updated:
                    logger.warning(
                        f"No notifications found for user_id {user_id} and project_id {project_id} to mark as read. No changes made."
                    )
                    return False
                conn.commit()
                return True
            except Exception as e:
                conn.rollback()
                logger.error(
                    f"Error marking all notifications as read for user_id {user_id} and project_id {project_id}: {e}"
                )
                return False
            finally:
                conn.close()

    def mark_notification_read(
        self, user_id: int, project_id: int, notification_id: int
    ) -> bool:
        conn = self.connection_factory()
        if not conn:
            raise RuntimeError("Database connection is unavailable.")

        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE [Notification_User]
                SET [status] = 'read'
                WHERE [user_id] = ? AND [notification_id] = (
                    SELECT [id] FROM [Notification] WHERE [project_id] = ? AND [id] = ?
                )
                """,
                user_id,
                project_id,
                notification_id,
            )
            found = cursor.rowcount > 0
            conn.commit()
            return found
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def get_notification_recipient_ids(self, notification_id: int) -> list[int]:
        """Retrieve user IDs of recipients for a specific notification."""
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SELECT user_id
                    FROM Notification_User
                    WHERE notification_id = ?
                    """,
                    (notification_id,),
                )
                return [row[0] for row in cursor.fetchall()]
            except Exception as e:
                logger.error(
                    f"Error retrieving recipients for notification_id {notification_id}: {e}"
                )
                raise
            finally:
                conn.close()

        return []
