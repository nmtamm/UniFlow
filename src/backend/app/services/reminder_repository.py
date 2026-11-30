"""SQL Server persistence for Proactive Notification (UC 2.13)."""

import logging
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Optional

from ..schemas.reminder import ReminderSettings
from .reminder_services import ReminderBackend, ReminderError, ReminderTaskRow

logger = logging.getLogger(__name__)


class DatabaseReminderBackend(ReminderBackend):
    """Database persistence implementation for ReminderBackend."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ..database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise ReminderError(
                503, "Database is unavailable for reminder service."
            )
        try:
            yield conn
        finally:
            conn.close()

    def all_project_ids(self, project_id: Optional[int] = None) -> list[int]:
        sql = """
            SELECT [id]
            FROM [Project]
            WHERE (? IS NULL OR [id] = ?)
            ORDER BY [id] ASC
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(sql, (project_id, project_id))
                return [int(row[0]) for row in cursor.fetchall()]
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to list projects (project_id=%s)", project_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def managed_project_ids(
        self, user_id: int, project_id: Optional[int] = None
    ) -> list[int]:
        sql = """
            SELECT pm.[project_id]
            FROM [Project_Member] AS pm
            INNER JOIN [Role] AS r ON r.[id] = pm.[role_id]
            WHERE pm.[user_id] = ?
              AND r.[name] = N'Manager'
              AND (? IS NULL OR pm.[project_id] = ?)
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(sql, (user_id, project_id, project_id))
                return [int(row[0]) for row in cursor.fetchall()]
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to load managed projects for user %s", user_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def sweep_due_project_reminders(
        self,
        user_id: int,
        invoked_at: datetime,
        project_id: Optional[int] = None,
    ) -> list[int]:
        sql_dt = invoked_at.astimezone(timezone.utc).replace(tzinfo=None)
        select_sql = """
            SELECT DISTINCT pm.[project_id]
            FROM [Project_Member] AS pm
            INNER JOIN [Project] AS p ON p.[id] = pm.[project_id]
            WHERE pm.[user_id] = ?
              AND (? IS NULL OR pm.[project_id] = ?)
              AND (
                  p.[latest_reminder_time] IS NULL
                  OR p.[latest_reminder_time] <= DATEADD(
                      minute, -p.[reminder_interval_minutes], ?
                  )
              )
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    select_sql,
                    (user_id, project_id, project_id, sql_dt),
                )
                due_project_ids = [int(row[0]) for row in cursor.fetchall()]
                if not due_project_ids:
                    conn.commit()
                    return []

                placeholders = ", ".join("?" for _ in due_project_ids)
                cursor.execute(
                    f"""
                    UPDATE [Project_Member]
                    SET [is_read_remind] = 0
                    WHERE [project_id] IN ({placeholders})
                    """,
                    due_project_ids,
                )
                cursor.execute(
                    f"""
                    UPDATE [Project]
                    SET [latest_reminder_time] = ?
                    WHERE [id] IN ({placeholders})
                    """,
                    [sql_dt, *due_project_ids],
                )
                conn.commit()
                return due_project_ids
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to sweep due reminder projects for user %s", user_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def unread_project_ids(
        self,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> list[int]:
        sql = """
            SELECT pm.[project_id]
            FROM [Project_Member] AS pm
            WHERE pm.[user_id] = ?
              AND pm.[is_read_remind] = 0
              AND (? IS NULL OR pm.[project_id] = ?)
            ORDER BY pm.[project_id] ASC
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(sql, (user_id, project_id, project_id))
                return [int(row[0]) for row in cursor.fetchall()]
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to load unread reminder projects for user %s", user_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def mark_project_reminders_read(
        self,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> None:
        sql = """
            UPDATE [Project_Member]
            SET [is_read_remind] = 1
            WHERE [user_id] = ?
              AND (? IS NULL OR [project_id] = ?)
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(sql, (user_id, project_id, project_id))
                conn.commit()
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to mark reminder projects read for user %s", user_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def tasks_awaiting(
        self,
        audience: str,
        user_id: int,
        project_id: Optional[int] = None,
        project_ids: Optional[list[int]] = None,
    ) -> list[ReminderTaskRow]:
        base_select = """
            SELECT
                t.[id],
                t.[title],
                t.[description],
                t.[status],
                t.[project_id],
                t.[user_id],
                t.[assigned_time],
                t.[due_date],
                t.[parent_task_id]
            FROM [Task] AS t
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                if audience == "manager":
                    if not project_ids:
                        return []
                    placeholders = ", ".join("?" for _ in project_ids)
                    sql = (
                        base_select
                        + f"""
                        WHERE t.[personal] = 0
                          AND t.[status] = N'in-review'
                          AND t.[project_id] IN ({placeholders})
                          AND (? IS NULL OR t.[project_id] = ?)
                        ORDER BY t.[id] DESC
                        """
                    )
                    params = [*project_ids, project_id, project_id]
                else:
                    sql = (
                        base_select
                        + """
                        WHERE t.[personal] = 0
                          AND t.[user_id] = ?
                          AND t.[status] IN (N'pending-accept', N'to-do', N'on-going')
                          AND (? IS NULL OR t.[project_id] = ?)
                        ORDER BY t.[id] DESC
                        """
                    )
                    params = [user_id, project_id, project_id]

                cursor.execute(sql, params)
                columns = [col[0] for col in cursor.description]
                return [
                    ReminderTaskRow.model_validate(dict(zip(columns, row)))
                    for row in cursor.fetchall()
                ]
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to query tasks awaiting reminder")
            raise ReminderError(503, "Database is unavailable.") from exc

    def project_reminder_settings(self, project_id: int) -> Optional[ReminderSettings]:
        sql = """
            SELECT
                p.[reminder_interval_minutes] AS [interval_minutes],
                p.[latest_reminder_time] AS [latest_reminder_time],
                (
                    SELECT MIN(t.[assigned_time])
                    FROM [Task] AS t
                    WHERE t.[project_id] = p.[id]
                ) AS [baseline_time]
            FROM [Project] AS p
            WHERE p.[id] = ?
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(sql, (project_id,))
                row = cursor.fetchone()
                if row is None:
                    return None
                return ReminderSettings(
                    interval_minutes=int(row[0]),
                    latest_reminder_time=row[1],
                    baseline_time=row[2],
                )
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to load reminder settings for project %s", project_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def save_project_reminder_settings(
        self, project_id: int, interval_minutes: int
    ) -> Optional[ReminderSettings]:
        update_sql = """
            UPDATE [Project]
            SET [reminder_interval_minutes] = ?
            WHERE [id] = ?
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(update_sql, (interval_minutes, project_id))
                conn.commit()
            return self.project_reminder_settings(project_id)
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception("Failed to save reminder settings for project %s", project_id)
            raise ReminderError(503, "Database is unavailable.") from exc

    def update_latest_reminder_time(
        self, project_id: int, latest_reminder_time: datetime
    ) -> Optional[ReminderSettings]:
        sql_dt = latest_reminder_time.astimezone(timezone.utc).replace(tzinfo=None)
        update_sql = """
            UPDATE [Project]
            SET [latest_reminder_time] = ?
            WHERE [id] = ?
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(update_sql, (sql_dt, project_id))
                conn.commit()
            return self.project_reminder_settings(project_id)
        except ReminderError:
            raise
        except Exception as exc:
            logger.exception(
                "Failed to update latest_reminder_time for project %s", project_id
            )
            raise ReminderError(503, "Database is unavailable.") from exc