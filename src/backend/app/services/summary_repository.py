"""SQL Server persistence; session locks serialize summaries across API workers."""

from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional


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
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


@dataclass
class ProjectSummary:
    id: int
    server_id: str
    platform: str
    checkpoint: Optional[datetime]
    summary: Optional[str]


class SummaryRepository:
    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ....database.database_connection import get_db_connection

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

    def get_project(self, conn, project_id):
        row = conn.cursor().execute(
            """SELECT id, server_id, platform, latest_summarization_time, latest_summary
            FROM [Project] WHERE id = ?""",
            project_id,
        ).fetchone()
        if row is None:
            raise SummaryError(404, "Project not found.")
        return ProjectSummary(row[0], row[1], row[2], utc(row[3]), row[4])

    def save(self, conn, project_id, summary, checkpoint):
        # One statement updates both fields and fires the existing notification trigger.
        conn.cursor().execute(
            """UPDATE [Project] SET latest_summary = ?, latest_summarization_time = ?
            WHERE id = ?""",
            summary, checkpoint.replace(tzinfo=None), project_id,
        )

