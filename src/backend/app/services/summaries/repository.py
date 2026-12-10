"""SQL Server persistence; session locks serialize summaries across API workers."""

from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional
from ...database.database_connection import get_db_connection


class SummaryError(Exception):
    def __init__(self, status_code, detail, retry_after=None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after


def utc(value):
    """The existing SQL DATETIME checkpoint stores UTC without an offset."""
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )


@dataclass
class ProjectSummary:
    id: int
    checkpoint: Optional[datetime]
    summary: Optional[str]
    project_id: int


class SummaryRepository:
    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ...database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise SummaryError(503, "Database is unavailable.")
        try:
            yield conn
        finally:
            conn.close()

    @contextmanager
    def locked(self, conn, project_id):
        resource = f"uniflow:summary:{project_id}"
        cursor = conn.cursor()
        cursor.execute(
            """SET NOCOUNT ON;
            DECLARE @result int;
            EXEC @result = sys.sp_getapplock @Resource=?, @LockMode='Exclusive',
                @LockOwner='Session', @LockTimeout=0;
            SELECT @result;""",
            resource,
        )
        if cursor.fetchone()[0] < 0:
            raise SummaryError(409, "A summary is already running for this project.")
        try:
            yield
        finally:
            # Explicit release is needed because ODBC may pool the SQL session.
            cursor.execute(
                "EXEC sys.sp_releaseapplock @Resource=?, @LockOwner='Session';",
                resource,
            )

    def get_project_summaries(self, project_id) -> list[ProjectSummary]:
        conn = self.connection_factory()
        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """SELECT [id], [checkpoint], [summary], [project_id]
                    FROM [Summary]
                    WHERE [project_id] = ?""",
                    project_id,
                )
                rows = cursor.fetchall()
                return [
                    ProjectSummary(
                        id=row[0],
                        checkpoint=utc(row[1]),
                        summary=row[2],
                        project_id=row[3],
                    )
                    for row in rows
                ]
            except Exception as exc:
                raise SummaryError(500, "Unable to fetch project summaries.") from exc

    @staticmethod
    def insert_summary(cursor, project_id, summary, checkpoint):
        cursor.execute(
            """INSERT INTO [Summary] ([checkpoint], [summary], [project_id])
            VALUES (?, ?, ?)""",
            utc(checkpoint).replace(tzinfo=None), summary, project_id,
        )

    def save(self, project_id, summary, checkpoint):
        with self.connection() as conn:
            self.insert_summary(conn.cursor(), project_id, summary, checkpoint)

    # =========================================================================
    # SAMPLE DATABASE CODE FOR SUMMARY SETTINGS TABLE (FOR DATABASE TEAM)
    # Reference: prepared_docs/api-contract/summary-api-contract.md
    # =========================================================================
    # def get_settings(self, conn, project_id: int) -> dict:
    #     cursor = conn.cursor()
    #     row = cursor.execute(
    #         """SELECT [project_id], [auto_summary_enabled], [min_time_minutes], [min_messages]
    #         FROM [SummarySettings]
    #         WHERE [project_id] = ?""",
    #         project_id,
    #     ).fetchone()
    #     if row is None:
    #         return {
    #             "project_id": project_id,
    #             "auto_summary_enabled": False,
    #             "min_time_minutes": 30,
    #             "min_messages": 10,
    #         }
    #     return {
    #         "project_id": row[0],
    #         "auto_summary_enabled": bool(row[1]),
    #         "min_time_minutes": row[2],
    #         "min_messages": row[3],
    #     }
    #
    # def save_settings(self, conn, project_id: int, settings: dict):
    #     cursor = conn.cursor()
    #     cursor.execute(
    #         """MERGE [SummarySettings] AS target
    #         USING (SELECT ? AS project_id) AS source
    #         ON target.project_id = source.project_id
    #         WHEN MATCHED THEN
    #             UPDATE SET auto_summary_enabled = ?, min_time_minutes = ?, min_messages = ?, updated_at = GETUTCDATE()
    #         WHEN NOT MATCHED THEN
    #             INSERT (project_id, auto_summary_enabled, min_time_minutes, min_messages, updated_at)
    #             VALUES (?, ?, ?, ?, GETUTCDATE());""",
    #         project_id,
    #         settings.get("auto_summary_enabled", False),
    #         settings.get("min_time_minutes", 30),
    #         settings.get("min_messages", 10),
    #         project_id,
    #         settings.get("auto_summary_enabled", False),
    #         settings.get("min_time_minutes", 30),
    #         settings.get("min_messages", 10),
    #     )
