"""SQL Server transaction boundaries for project LLM runs."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from ..projects.repository import ProjectRepository, ProjectSettingsError


def utc_naive(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def after_minutes(value, minutes):
    try:
        return value + timedelta(minutes=minutes)
    except OverflowError:
        return datetime.max


@dataclass(frozen=True)
class Operation:
    status_column: str
    latest_column: str
    enabled_column: str
    interval_column: str
    cursor_prefix: str


OPERATIONS = {
    "summary": Operation(
        "summarization_status", "latest_summarization_time", "auto_summary_enabled",
        "auto_summary_interval_minutes", "summary",
    ),
    "extract": Operation(
        "extraction_status", "latest_extraction_time", "auto_extract_enabled",
        "auto_extract_interval_minutes", "extract",
    ),
}
LEASE_SECONDS = 120
PROPOSAL_KINDS = ("sprint", "purpose")
MANUAL_KINDS = (*PROPOSAL_KINDS, "performance_review")


@dataclass(frozen=True)
class CandidateKey:
    id: int
    ciphertext: bytes | None


@dataclass(frozen=True)
class KeySnapshot:
    unlocked: bool
    revision: int
    keys: list[CandidateKey]
    retry_at: dict[tuple[int, str], datetime]


@dataclass(frozen=True)
class Claim:
    status: str
    token: str | None = None
    retry_at: datetime | None = None
    reason: str | None = None
    previous_run_at: datetime | None = None
    server_id: str | None = None
    platform: str | None = None
    message_limit: int = 200
    cursor_time: datetime | None = None
    cursor_id: int | None = None


def scheduled_due(last_run, interval, retry_at, now):
    if retry_at is not None:
        return retry_at
    return after_minutes(last_run, interval) if last_run is not None else now


class RunRepository(ProjectRepository):
    def verify_ready(self):
        """Fail startup early when the database handoff is incomplete."""
        with self.settings_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """SELECT TOP (0) ai_limits_unlocked, ai_key_revision, ai_run_token,
                    ai_run_expires_at, ai_run_called_at, last_llm_run_at, summary_cursor_time,
                    summary_cursor_id, extract_cursor_time, extract_cursor_id,
                    summary_retry_at, extract_retry_at FROM Project"""
            )
            cursor.execute("SELECT TOP (0) key_id, model, retry_at FROM Project_Ai_Model_Retry")
            cursor.execute(
                """SELECT TOP (1) id FROM Project_Api_Key WHERE key_ciphertext IS NULL
                    OR key_fingerprint IS NULL OR key_hint IS NULL"""
            )
            if cursor.fetchone() is not None:
                raise ProjectSettingsError(503, "Project AI key migration is incomplete.")

    @staticmethod
    def _take_row(cursor, project_id):
        cursor.execute(
            "SELECT * FROM Project WITH (UPDLOCK, HOLDLOCK) WHERE id = ?", project_id
        )
        row = cursor.fetchone()
        if row is None:
            raise ProjectSettingsError(404, "Project not found.")
        return {column[0]: value for column, value in zip(cursor.description, row)}

    @staticmethod
    def _check_owner(row, token, now):
        expires = row["ai_run_expires_at"]
        if row["ai_run_token"] != token or expires is None or expires <= now:
            raise ProjectSettingsError(409, "This AI run no longer owns the project.", code="ai_run_expired")

    @staticmethod
    def _due(row, operation, now):
        return scheduled_due(
            row[operation.latest_column],
            row[operation.interval_column],
            row[f"{operation.cursor_prefix}_retry_at"],
            now,
        )

    def due_jobs(self, project_id, now):
        with self.settings_connection(transactional=True) as conn:
            row = self._take_row(conn.cursor(), project_id)
            ordered = sorted(
                (self._due(row, operation, now), row[operation.latest_column] or datetime.min, name)
                for name, operation in OPERATIONS.items()
                if row[operation.enabled_column]
            )
            return [(due, name) for due, _, name in ordered]

    def claim(self, project_id, kind, now, *, user_id=None):
        # Manual AI requests share the project lease and cooldown without a chat job.
        operation = None if kind in MANUAL_KINDS else OPERATIONS[kind]
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            row = self._take_row(cursor, project_id)
            status = row[operation.status_column] if operation else "idle"
            if kind in PROPOSAL_KINDS:
                self._require_project_manager(cursor, project_id, user_id)
            elif operation is not None and user_id is None:
                if not row[operation.enabled_column]:
                    return Claim(status, reason="disabled")
                due = self._due(row, operation, now)
                if due > now:
                    return Claim(status, retry_at=due, reason="not_due")
            else:
                cursor.execute(
                    "SELECT 1 FROM Project_Member WHERE project_id = ? AND user_id = ? AND pending_accept = 0",
                    project_id, user_id,
                )
                if cursor.fetchone() is None:
                    raise ProjectSettingsError(403, "You are not a member of this project.")

            expires = row["ai_run_expires_at"]
            if row["ai_run_token"] and expires is not None and expires > now:
                self._defer(cursor, project_id, operation, expires, scheduled=user_id is None)
                return Claim("processing", retry_at=expires, reason="busy")

            if operation:
                for existing in OPERATIONS.values():
                    if row[existing.status_column] == "processing":
                        cursor.execute(f"UPDATE Project SET {existing.status_column} = 'idle' WHERE id = ?", project_id)
                        if existing == operation:
                            status = "idle"

            previous = max(
                filter(None, (row["last_llm_run_at"], row["ai_run_called_at"])), default=None
            )
            if row["ai_run_called_at"] is not None:
                cursor.execute(
                    """UPDATE Project SET last_llm_run_at = ?, ai_run_called_at = NULL,
                        ai_run_token = NULL, ai_run_expires_at = NULL WHERE id = ?""",
                    previous, project_id,
                )
            if previous is not None:
                due = after_minutes(previous, row["llm_cooldown_minutes"])
                if now < due:
                    self._defer(cursor, project_id, operation, due, scheduled=user_id is None)
                    return Claim(status, retry_at=due, reason="cooldown")

            token = str(uuid4())
            job_status = f", {operation.status_column} = 'processing'" if operation else ""
            cursor.execute(
                f"UPDATE Project SET ai_run_token = ?, ai_run_expires_at = ?{job_status} WHERE id = ?",
                token, now + timedelta(seconds=LEASE_SECONDS), project_id,
            )
            if operation is None:
                return Claim("processing", token=token, previous_run_at=previous)
            return Claim(
                "processing", token=token, previous_run_at=previous,
                server_id=row["server_id"], platform=row["platform"],
                message_limit=min(200, row["max_messages_per_llm_run"]),
                cursor_time=row[f"{operation.cursor_prefix}_cursor_time"],
                cursor_id=row[f"{operation.cursor_prefix}_cursor_id"],
            )

    @staticmethod
    def _defer(cursor, project_id, operation, due, *, scheduled):
        if scheduled:
            cursor.execute(
                f"UPDATE Project SET {operation.cursor_prefix}_retry_at = ? WHERE id = ? AND "
                f"({operation.cursor_prefix}_retry_at IS NULL OR {operation.cursor_prefix}_retry_at <> ?)",
                due, project_id, due,
            )

    def heartbeat(self, project_id, token, now):
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            self._check_owner(self._take_row(cursor, project_id), token, now)
            cursor.execute(
                "UPDATE Project SET ai_run_expires_at = ? WHERE id = ?",
                now + timedelta(seconds=LEASE_SECONDS), project_id,
            )

    def keys(self, project_id, token, now):
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            row = self._take_row(cursor, project_id)
            self._check_owner(row, token, now)
            cursor.execute(
                "SELECT id, key_ciphertext FROM Project_Api_Key WHERE project_id = ? ORDER BY id",
                project_id,
            )
            keys = [CandidateKey(*record) for record in cursor.fetchall()]
            cursor.execute(
                """SELECT r.key_id, r.model, r.retry_at FROM Project_Ai_Model_Retry r
                JOIN Project_Api_Key k ON k.id = r.key_id WHERE k.project_id = ? AND r.retry_at > ?""",
                project_id, now,
            )
            retries = {(key_id, model): retry for key_id, model, retry in cursor.fetchall()}
            return KeySnapshot(bool(row["ai_limits_unlocked"]), row["ai_key_revision"], keys, retries)

    def key_revision_matches(self, project_id, token, revision, now):
        with self.settings_connection(transactional=True) as conn:
            row = self._take_row(conn.cursor(), project_id)
            self._check_owner(row, token, now)
            return row["ai_key_revision"] == revision

    def record_quota(self, project_id, token, key_id, model, retry_at, now):
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            self._check_owner(self._take_row(cursor, project_id), token, now)
            cursor.execute(
                """UPDATE Project_Ai_Model_Retry SET retry_at = ? WHERE key_id = ? AND model = ?;
                IF @@ROWCOUNT = 0
                    INSERT INTO Project_Ai_Model_Retry (key_id, model, retry_at)
                    SELECT id, ?, ? FROM Project_Api_Key WHERE id = ? AND project_id = ?;""",
                retry_at, key_id, model, model, retry_at, key_id, project_id,
            )

    def shared_gate(self, project_id, token, revision, now, *, reserve_dispatch):
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            row = self._take_row(cursor, project_id)
            self._check_owner(row, token, now)
            if revision != row["ai_key_revision"]:
                return False, None
            if row["ai_limits_unlocked"] or row["llm_cooldown_minutes"] < 30:
                self.reset_ai_policy(cursor, project_id)
                row = self._take_row(cursor, project_id)
            previous = row["last_llm_run_at"]
            due = after_minutes(previous, row["llm_cooldown_minutes"]) if previous else now
            if due > now:
                return True, due
            if reserve_dispatch:
                cursor.execute("UPDATE Project SET ai_run_called_at = ? WHERE id = ?", now, project_id)
            return True, None

    @staticmethod
    def _unlock_limits(cursor, project_id, key_id):
        if key_id is not None:
            cursor.execute(
                """UPDATE Project SET ai_limits_unlocked = 1 WHERE id = ? AND ai_limits_unlocked = 0
                AND EXISTS (SELECT 1 FROM Project_Api_Key WHERE id = ? AND project_id = ?)""",
                project_id, key_id, project_id,
            )

    def commit_batch(self, project_id, kind, token, key_id, position, save_batch, now):
        operation = OPERATIONS[kind]
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            self._check_owner(self._take_row(cursor, project_id), token, now)
            save_batch(cursor)
            self._unlock_limits(cursor, project_id, key_id)
            prefix = operation.cursor_prefix
            cursor.execute(
                f"""UPDATE Project SET {prefix}_cursor_time = ?, {prefix}_cursor_id = ?,
                    ai_run_called_at = ? WHERE id = ?""",
                *position, now, project_id,
            )

    def finish(
        self, project_id, kind, token, status, now, *, called_at=None, retry_at=None, key_id=None
    ):
        operation = None if kind in MANUAL_KINDS else OPERATIONS[kind]
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            row = self._take_row(cursor, project_id)
            self._check_owner(row, token, now)
            called_at = max(filter(None, (called_at, row["ai_run_called_at"])), default=None)
            if retry_at is not None and called_at is not None:
                retry_at = max(retry_at, after_minutes(called_at, row["llm_cooldown_minutes"]))
            if operation is None:
                self._unlock_limits(cursor, project_id, key_id)
                cursor.execute(
                    """UPDATE Project SET last_llm_run_at = COALESCE(?, last_llm_run_at),
                        ai_run_called_at = NULL, ai_run_token = NULL, ai_run_expires_at = NULL
                        WHERE id = ?""",
                    called_at, project_id,
                )
            elif retry_at is None or status != "idle":
                cursor.execute(
                    f"""UPDATE Project SET {operation.status_column} = ?, {operation.latest_column} = ?,
                        {operation.cursor_prefix}_retry_at = CASE WHEN {operation.enabled_column} = 1
                            THEN ? ELSE NULL END,
                        last_llm_run_at = COALESCE(?, last_llm_run_at), ai_run_called_at = NULL,
                        ai_run_token = NULL, ai_run_expires_at = NULL WHERE id = ?""",
                    status, now, retry_at, called_at, project_id,
                )
            else:
                cursor.execute(
                    f"""UPDATE Project SET {operation.status_column} = 'idle',
                        {operation.cursor_prefix}_retry_at = CASE WHEN {operation.enabled_column} = 1
                            THEN ? ELSE NULL END,
                        last_llm_run_at = COALESCE(?, last_llm_run_at), ai_run_called_at = NULL,
                        ai_run_token = NULL, ai_run_expires_at = NULL WHERE id = ?""",
                    retry_at, called_at, project_id,
                )
            return retry_at
