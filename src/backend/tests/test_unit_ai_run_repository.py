"""Unit tests for AI RunRepository SQL transaction boundaries."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

from app.services.ai.run_repository import CandidateKey, KeySnapshot, RunRepository
from app.services.projects.repository import ProjectSettingsError

NOW = datetime(2026, 12, 26, 12, 0, 0)

PROJECT_COLS = (
    "id",
    "server_id",
    "platform",
    "summarization_status",
    "latest_summarization_time",
    "auto_summary_enabled",
    "auto_summary_interval_minutes",
    "summary_cursor_time",
    "summary_cursor_id",
    "summary_retry_at",
    "extraction_status",
    "latest_extraction_time",
    "auto_extract_enabled",
    "auto_extract_interval_minutes",
    "extract_cursor_time",
    "extract_cursor_id",
    "extract_retry_at",
    "ai_limits_unlocked",
    "ai_key_revision",
    "ai_run_token",
    "ai_run_expires_at",
    "ai_run_called_at",
    "last_llm_run_at",
    "llm_cooldown_minutes",
    "max_messages_per_llm_run",
)


def _project_row(**overrides) -> tuple:
    base = {
        "id": 1,
        "server_id": "srv-1",
        "platform": "Discord",
        "summarization_status": "idle",
        "latest_summarization_time": NOW - timedelta(hours=2),
        "auto_summary_enabled": 1,
        "auto_summary_interval_minutes": 60,
        "summary_cursor_time": NOW - timedelta(hours=2),
        "summary_cursor_id": 10,
        "summary_retry_at": None,
        "extraction_status": "idle",
        "latest_extraction_time": NOW - timedelta(hours=2),
        "auto_extract_enabled": 1,
        "auto_extract_interval_minutes": 60,
        "extract_cursor_time": NOW - timedelta(hours=2),
        "extract_cursor_id": 20,
        "extract_retry_at": None,
        "ai_limits_unlocked": 0,
        "ai_key_revision": 3,
        "ai_run_token": "tok-1",
        "ai_run_expires_at": NOW + timedelta(minutes=2),
        "ai_run_called_at": None,
        "last_llm_run_at": None,
        "llm_cooldown_minutes": 30,
        "max_messages_per_llm_run": 350,
    }
    base.update(overrides)
    return tuple(base[c] for c in PROJECT_COLS)


class _FakeCursor:
    def __init__(self, fetchone_results=None, fetchall_results=None):
        self.fetchone_results = list(fetchone_results or [])
        self.fetchall_results = list(fetchall_results or [])
        self.description = [(c,) for c in PROJECT_COLS]
        self.executed: list[tuple[str, tuple]] = []

    def execute(self, sql, *params):
        self.executed.append((sql, params))

    def fetchone(self):
        return self.fetchone_results.pop(0) if self.fetchone_results else None

    def fetchall(self):
        return self.fetchall_results.pop(0) if self.fetchall_results else []


class _FakeConn:
    def __init__(self, cursor: _FakeCursor):
        self._cursor = cursor
        self.committed = False
        self.rolled_back = False
        self.closed = False

    def cursor(self):
        return self._cursor

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


class RunRepositoryUnitTests(unittest.TestCase):
    def _repo(self, cursor: _FakeCursor) -> tuple[RunRepository, _FakeConn]:
        conn = _FakeConn(cursor)
        return RunRepository(connection_factory=lambda: conn), conn

    def test_take_row_404_and_check_owner_409(self):
        repo, _ = self._repo(_FakeCursor(fetchone_results=[None]))
        with self.assertRaises(ProjectSettingsError) as ctx:
            repo.heartbeat(99, "tok-1", NOW)
        self.assertEqual(ctx.exception.status_code, 404)

        expired = _project_row(ai_run_expires_at=NOW - timedelta(seconds=1))
        repo2, _ = self._repo(_FakeCursor(fetchone_results=[expired]))
        with self.assertRaises(ProjectSettingsError) as ctx2:
            repo2.heartbeat(1, "tok-1", NOW)
        self.assertEqual(ctx2.exception.status_code, 409)
        self.assertEqual(ctx2.exception.code, "ai_run_expired")

    def test_claim_scheduled_disabled_not_due_busy_and_cooldown(self):
        # Scheduled disabled
        repo, _ = self._repo(_FakeCursor(fetchone_results=[_project_row(auto_summary_enabled=0)]))
        self.assertEqual(repo.claim(1, "summary", NOW).reason, "disabled")

        # Scheduled not due
        future_row = _project_row(latest_summarization_time=NOW - timedelta(minutes=10))
        repo2, _ = self._repo(_FakeCursor(fetchone_results=[future_row]))
        self.assertEqual(repo2.claim(1, "summary", NOW).reason, "not_due")

        # Busy with active unexpired lease -> scheduled calls _defer UPDATE
        cur_busy = _FakeCursor(fetchone_results=[_project_row()])
        repo3, _ = self._repo(cur_busy)
        res_busy = repo3.claim(1, "summary", NOW)
        self.assertEqual(res_busy.reason, "busy")
        self.assertTrue(any("summary_retry_at" in sql for sql, _ in cur_busy.executed))

        # Manual non-member -> 403
        cur_nm = _FakeCursor(fetchone_results=[_project_row(), None])
        repo4, _ = self._repo(cur_nm)
        with self.assertRaises(ProjectSettingsError) as ctx:
            repo4.claim(1, "summary", NOW, user_id=7)
        self.assertEqual(ctx.exception.status_code, 403)

        # Manual stale processing + stale ai_run_called_at inside cooldown -> returns cooldown
        stale = _project_row(
            summarization_status="processing",
            ai_run_token="old",
            ai_run_expires_at=NOW - timedelta(minutes=5),
            ai_run_called_at=NOW - timedelta(minutes=5),
            last_llm_run_at=NOW - timedelta(minutes=10),
        )
        cur_cd = _FakeCursor(fetchone_results=[stale, (1,)])
        repo5, _ = self._repo(cur_cd)
        res_cd = repo5.claim(1, "summary", NOW, user_id=7)
        self.assertEqual(res_cd.reason, "cooldown")
        self.assertEqual(res_cd.status, "idle")

        # Successful manual claim caps message_limit at 200
        ready = _project_row(ai_run_token=None, ai_run_expires_at=None, max_messages_per_llm_run=350)
        cur_ok = _FakeCursor(fetchone_results=[ready, (1,)])
        repo6, conn6 = self._repo(cur_ok)
        res_ok = repo6.claim(1, "summary", NOW, user_id=7)
        self.assertEqual(res_ok.status, "processing")
        self.assertEqual(res_ok.message_limit, 200)
        self.assertIsNotNone(res_ok.token)
        self.assertTrue(conn6.committed)

    def test_heartbeat_keys_revision_and_record_quota(self):
        cur = _FakeCursor(fetchone_results=[_project_row()])
        repo, conn = self._repo(cur)
        repo.heartbeat(1, "tok-1", NOW)
        self.assertTrue(conn.committed)

        retry_time = NOW + timedelta(minutes=10)
        cur_keys = _FakeCursor(
            fetchone_results=[_project_row(ai_limits_unlocked=1)],
            fetchall_results=[[(11, b"cipher")], [(11, "gemini-3.5-flash", retry_time)]],
        )
        repo_k, _ = self._repo(cur_keys)
        snap = repo_k.keys(1, "tok-1", NOW)
        self.assertIsInstance(snap, KeySnapshot)
        self.assertTrue(snap.unlocked)
        self.assertEqual(snap.keys, [CandidateKey(11, b"cipher")])
        self.assertEqual(snap.retry_at, {(11, "gemini-3.5-flash"): retry_time})

        repo_r, _ = self._repo(_FakeCursor(fetchone_results=[_project_row(ai_key_revision=3)]))
        self.assertTrue(repo_r.key_revision_matches(1, "tok-1", 3, NOW))
        repo_r2, _ = self._repo(_FakeCursor(fetchone_results=[_project_row(ai_key_revision=4)]))
        self.assertFalse(repo_r2.key_revision_matches(1, "tok-1", 3, NOW))

        cur_q = _FakeCursor(fetchone_results=[_project_row()])
        repo_q, conn_q = self._repo(cur_q)
        repo_q.record_quota(1, "tok-1", 11, "gemini-3.5-flash", retry_time, NOW)
        self.assertTrue(conn_q.committed)

    def test_shared_gate_commit_batch_and_finish(self):
        # Revision mismatch
        repo_mm, _ = self._repo(_FakeCursor(fetchone_results=[_project_row(ai_key_revision=9)]))
        self.assertEqual(repo_mm.shared_gate(1, "tok-1", 3, NOW, reserve_dispatch=True), (False, None))

        # Unlocked triggers reset_ai_policy and hits cooldown
        cur_cd = _FakeCursor(
            fetchone_results=[
                _project_row(ai_limits_unlocked=1, llm_cooldown_minutes=5),
                _project_row(ai_limits_unlocked=0, llm_cooldown_minutes=30, last_llm_run_at=NOW - timedelta(minutes=5)),
            ]
        )
        repo_cd, _ = self._repo(cur_cd)
        with patch.object(repo_cd, "reset_ai_policy") as reset_mock:
            ok, due = repo_cd.shared_gate(1, "tok-1", 3, NOW, reserve_dispatch=False)
            reset_mock.assert_called_once()
        self.assertTrue(ok)
        self.assertGreater(due, NOW)

        # Ready with reserve_dispatch=True updates ai_run_called_at
        cur_go = _FakeCursor(fetchone_results=[_project_row(last_llm_run_at=None)])
        repo_go, _ = self._repo(cur_go)
        self.assertEqual(repo_go.shared_gate(1, "tok-1", 3, NOW, reserve_dispatch=True), (True, None))
        self.assertTrue(any("ai_run_called_at" in sql for sql, _ in cur_go.executed))

        # commit_batch with key_id unlocks limits
        cur_cb = _FakeCursor(fetchone_results=[_project_row()])
        repo_cb, conn_cb = self._repo(cur_cb)
        saved = []
        repo_cb.commit_batch(1, "summary", "tok-1", 11, (NOW, 42), lambda c: saved.append(c), NOW)
        self.assertEqual(len(saved), 1)
        self.assertTrue(any("ai_limits_unlocked = 1" in sql for sql, _ in cur_cb.executed))
        self.assertTrue(conn_cb.committed)

        # finish completed (retry_at=None)
        cur_fin1 = _FakeCursor(fetchone_results=[_project_row()])
        repo_fin1, _ = self._repo(cur_fin1)
        self.assertIsNone(repo_fin1.finish(1, "summary", "tok-1", "completed", NOW))

        # finish idle with retry_at clamps against called_at + cooldown
        cur_fin2 = _FakeCursor(fetchone_results=[_project_row(ai_run_called_at=NOW)])
        repo_fin2, _ = self._repo(cur_fin2)
        retry_early = NOW + timedelta(minutes=2)
        clamped = repo_fin2.finish(1, "summary", "tok-1", "idle", NOW, called_at=NOW, retry_at=retry_early)
        self.assertEqual(clamped, NOW + timedelta(minutes=30))


if __name__ == "__main__":
    unittest.main()
