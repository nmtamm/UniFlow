"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from ...database.database_connection import get_db_connection
from ...schemas.notification import Notification

logger = logging.getLogger(__name__)
from ..projects.repository import get_manager_id

_NOTIFICATION_USER_UPDATE_COLUMNS = {"status": "[status]"}


def update_notification_user_records(
    cursor, user_id: int, project_id: int, updates: dict
) -> bool:
    """Apply allowlisted Notification_User updates for a user's project notifications."""
    unknown_fields = updates.keys() - _NOTIFICATION_USER_UPDATE_COLUMNS.keys()
    if unknown_fields:
        raise ValueError(
            f"Unsupported Notification_User update fields: {sorted(unknown_fields)}"
        )
    if not updates:
        return False

    fields = list(updates)
    set_clause = ", ".join(
        f"{_NOTIFICATION_USER_UPDATE_COLUMNS[field]} = ?" for field in fields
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


def get_notifications(user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()

            cursor.execute(
                """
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
                    af.reason AS feedback_reason
                FROM Notification_User nu
                JOIN Notification n
                    ON nu.notification_id = n.id
                LEFT JOIN [Task] t
                    ON n.task_id = t.id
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

                manager_id = get_manager_id(user_id, row[3])

                notification = Notification(
                    id=row[0],
                    user_id=user_id,
                    project_id=row[3],
                    task_id=row[4],
                    created_at=row[2].isoformat() if row[2] else None,
                    unread=unread,
                    task_title=row[7],
                    due_date=row[8].isoformat() if row[8] else None,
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
            logger.error(f"Error retrieving notifications for user_id {user_id}: {e}")
            raise

        finally:
            conn.close()

    return []

def mark_all_notifications_read(user_id: int, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Marking all notifications as read for user_id: {user_id} and project_id: {project_id}"
            )
            cursor = conn.cursor()
            updated = update_notification_user_records(
                cursor, user_id, project_id, {"status": "read"}
            )
            if not updated:
                logger.warning(
                    f"No notifications found for user_id {user_id} and project_id {project_id} to mark as read. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"All notifications marked as read for user_id {user_id} and project_id {project_id}."
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error marking all notifications as read for user_id {user_id} and project_id {project_id}: {e}"
            )
            return False
        finally:
            conn.close()
