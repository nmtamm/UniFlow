from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from ...database.database_connection import get_db_connection

from ...schemas.summary import ProjectSummary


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
