"""SQL Server persistence; session locks serialize summaries across API workers."""

from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from ..projects.repository import ProjectRepository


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
    llm_cooldown_minutes: Optional[int] = None
    auto_summary_interval_minutes: Optional[int] = None
    last_extraction_time: Optional[datetime] = None


class SummaryRepository:
    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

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

    def get_project(self, conn, project_id):
        cursor = conn.cursor()
        row = cursor.execute(
            """SELECT [id], [server_id], [platform], [latest_summarization_time],
                      [llm_cooldown_minutes], [auto_summary_interval_minutes],
                      [latest_extraction_time]
            FROM [Project] WHERE [id] = ?""",
            project_id,
        ).fetchone()
        if row is None:
            raise SummaryError(404, "Project not found.")
        summary_row = cursor.execute(
            """SELECT TOP 1 [summary], [checkpoint]
            FROM [Summary]
            WHERE [project_id] = ?
            ORDER BY [checkpoint] DESC, [id] DESC""",
            project_id,
        ).fetchone()
        latest_summary = summary_row[0] if summary_row else None
        checkpoint = utc(row[3]) or (utc(summary_row[1]) if summary_row else None)
        llm_cd = int(row[4]) if len(row) > 4 and row[4] is not None else None
        auto_cd = int(row[5]) if len(row) > 5 and row[5] is not None else None
        last_ext = utc(row[6]) if len(row) > 6 and row[6] is not None else None
        return ProjectSummary(
            row[0],
            row[1],
            row[2],
            checkpoint,
            latest_summary,
            llm_cooldown_minutes=llm_cd,
            auto_summary_interval_minutes=auto_cd,
            last_extraction_time=last_ext,
        )

    @staticmethod
    def fetch_telegram_messages(
        conn,
        server_id: str,
        checkpoint: Optional[datetime],
        until: datetime,
    ) -> list[dict]:
        try:
            chat_id = int(str(server_id).strip())
        except ValueError as exc:
            raise SummaryError(400, f"Invalid Telegram chat ID: {server_id}") from exc

        where = ["[chat_id] = ?", "[timestamp] <= ?"]
        params = [chat_id, until.astimezone(timezone.utc).replace(tzinfo=None)]
        if checkpoint is not None:
            where.append("[timestamp] > ?")
            params.append(checkpoint.astimezone(timezone.utc).replace(tzinfo=None))

        rows = (
            conn.cursor()
            .execute(
                f"""SELECT [id], [content], [timestamp]
                FROM [Telegram_Message]
                WHERE {' AND '.join(where)}
                ORDER BY [timestamp] ASC, [id] ASC""",
                *params,
            )
            .fetchall()
        )
        return [
            {
                "id": str(row[0]),
                "content": row[1] or "",
                "timestamp": utc(row[2]).isoformat() if row[2] is not None else until.isoformat(),
            }
            for row in rows
        ]

    def save(self, conn, project_id, summary, checkpoint):
        naive_cp = checkpoint.replace(tzinfo=None)
        cursor = conn.cursor()
        cursor.execute(
            """INSERT INTO [Summary] ([checkpoint], [summary], [project_id])
            VALUES (?, ?, ?)""",
            naive_cp,
            summary,
            project_id,
        )
        ProjectRepository().update_project_record(
            cursor,
            {"latest_summarization_time": naive_cp},
            project_id=project_id,
        )

    def save_min_time(self, conn, project_id: int, min_time_minutes: int) -> None:
        cursor = conn.cursor()
        ProjectRepository().update_project_record(
            cursor,
            {"auto_summary_interval_minutes": max(0, int(min_time_minutes))},
            project_id=project_id,
        )
        if hasattr(conn, "commit"):
            conn.commit()

    def get_checkpoints(self, conn, project_id: int) -> list[dict]:
        cursor = conn.cursor()
        proj = cursor.execute(
            """SELECT [id] FROM [Project] WHERE [id] = ?""",
            project_id,
        ).fetchone()
        if proj is None:
            raise SummaryError(404, "Project not found.")

        rows = cursor.execute(
            """SELECT [id], [project_id], [checkpoint], [summary]
            FROM [Summary]
            WHERE [project_id] = ?
            ORDER BY [checkpoint] ASC, [id] ASC""",
            project_id,
        ).fetchall()

        result = []
        n = len(rows)
        for idx, row in enumerate(rows):
            result.append({
                "id": row[0],
                "project_id": row[1],
                "checkpoint": utc(row[2]),
                "summary": row[3],
                "is_latest": idx == n - 1,
            })
        return result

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



