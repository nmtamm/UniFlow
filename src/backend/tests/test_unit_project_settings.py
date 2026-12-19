import asyncio
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from cryptography.fernet import Fernet
from google.genai import errors
from pydantic import ValidationError

from app.services.ai.key_crypto import KeyProtection, KeyProtectionError
from app.services.ai.key_repository import ProjectKeyRepository
from app.services.ai.provider import Attempt, Failure, GeminiProvider, classify
from app.services.ai.run_repository import (
    RunRepository,
    after_minutes,
    scheduled_due,
    utc_naive,
)
from app.services.projects.repository import ProjectSettingsError
from app.services.projects.see_manager import (
    ExtractionStatusSSEManager,
    ProjectSchedulerSSEManager,
    ReminderSSEManager,
    SummaryStatusSSEManager,
)


class KeyCryptoTests(unittest.TestCase):
    def test_protect_and_reveal_roundtrip_and_errors(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(KeyProtectionError):
                KeyProtection()

        fernet_key = Fernet.generate_key().decode("ascii")
        with patch.dict(
            os.environ,
            {
                "PROJECT_AI_KEY_ENCRYPTION_KEY": fernet_key,
                "PROJECT_AI_KEY_HMAC_KEY": "abcd",  # not 32 bytes
            },
        ):
            with self.assertRaises(KeyProtectionError):
                KeyProtection()

        hmac_hex = ("01" * 32)
        with patch.dict(
            os.environ,
            {
                "PROJECT_AI_KEY_ENCRYPTION_KEY": fernet_key,
                "PROJECT_AI_KEY_HMAC_KEY": hmac_hex,
            },
        ):
            kp = KeyProtection()
            protected = kp.protect(7, "AIzaSyTestKey1234")
            self.assertEqual(protected.hint, "AIza…1234")
            self.assertEqual(kp.reveal(protected.ciphertext), "AIzaSyTestKey1234")

            with self.assertRaises(KeyProtectionError):
                kp.reveal(b"not-valid-fernet-token")


class KeyRepositoryTests(unittest.TestCase):
    def _make_repo(self):
        conn = MagicMock()
        cursor = conn.cursor.return_value
        conn.__enter__ = MagicMock(return_value=conn)
        conn.__exit__ = MagicMock(return_value=False)
        repo = ProjectKeyRepository(connection_factory=lambda: conn)
        return repo, conn, cursor

    def test_key_repository_crud_and_guards(self):
        repo, conn, cursor = self._make_repo()

        cursor.fetchone.side_effect = [(1, "Manager")]
        repo.require_manager(1, 5)

        cursor.fetchone.side_effect = [(False, 0), (1, "Manager")]
        cursor.fetchall.return_value = [(1, "AIza…1234")]
        listed = repo.list_keys(1, 5)
        self.assertFalse(listed["limits_unlocked"])
        self.assertEqual(len(listed["keys"]), 1)

        # Incomplete migration in _collection
        cursor.fetchone.side_effect = [(True, 0), (1, "Manager")]
        cursor.fetchall.return_value = [(1, "")]
        with self.assertRaises(ProjectSettingsError) as ctx_mig:
            repo.list_keys(1, 5)
        self.assertEqual(ctx_mig.exception.status_code, 503)

        # add_key duplicate & limit & success
        fake_key = SimpleNamespace(ciphertext=b"c", fingerprint=b"fp1", hint="AIza…1111")
        cursor.fetchone.side_effect = [(False, 0), (1, "Manager")]
        cursor.fetchall.return_value = [(b"fp1",)]
        with self.assertRaises(ProjectSettingsError) as ctx_dup:
            repo.add_key(1, 5, fake_key)
        self.assertEqual(ctx_dup.exception.code, "api_key_duplicate")

        cursor.fetchone.side_effect = [(False, 0), (1, "Manager")]
        cursor.fetchall.return_value = [(b"other",)] * 10
        with self.assertRaises(ProjectSettingsError) as ctx_lim:
            repo.add_key(1, 5, fake_key)
        self.assertEqual(ctx_lim.exception.code, "api_key_limit")

        cursor.fetchone.side_effect = [(False, 0), (1, "Manager")]
        cursor.fetchall.side_effect = [[], [(10, "AIza…1111")]]
        added = repo.add_key(1, 5, fake_key)
        self.assertTrue(added["limits_unlocked"])

        # delete_key 404 & success with reset_ai_policy
        cursor.fetchall.side_effect = None
        cursor.fetchone.side_effect = [(True, 1), (1, "Manager"), None]
        with self.assertRaises(ProjectSettingsError) as ctx_404:
            repo.delete_key(1, 5, 99)
        self.assertEqual(ctx_404.exception.status_code, 404)

        cursor.fetchone.side_effect = [
            (True, 1),
            (1, "Manager"),
            (10,),
            None,
            (1, "Alpha", "Discord", None, 2, False, 30, False, 60, 200, 30, 1440, "srv-1", True, 1),
        ]
        repo.delete_key(1, 5, 10)


class ProviderTests(unittest.TestCase):
    def _api_err(self, code, details=None, headers=None):
        exc = errors.APIError(code, {"error": {"details": details or []}})
        exc.code = code
        exc.details = {"error": {"details": details or []}}
        exc.response = SimpleNamespace(headers=headers or {})
        return exc

    def test_classify_all_codes(self):
        res_429 = classify(
            self._api_err(429, details=[{"retryDelay": "12.2s"}], headers={"retry-after": "5"})
        )
        self.assertEqual(res_429.failure, Failure.QUOTA)
        self.assertEqual(res_429.retry_seconds, 13)

        self.assertEqual(classify(self._api_err(401)).failure, Failure.CREDENTIAL)
        self.assertEqual(
            classify(self._api_err(400, details=[{"reason": "API_KEY_INVALID"}])).failure,
            Failure.CREDENTIAL,
        )
        self.assertEqual(classify(self._api_err(404)).failure, Failure.MODEL)
        self.assertEqual(classify(self._api_err(503)).failure, Failure.TEMPORARY)
        self.assertEqual(classify(self._api_err(400)).failure, Failure.REQUEST)

    def test_gemini_provider_validate_and_generate(self):
        provider = GeminiProvider()
        fake_client = MagicMock()
        fake_client.__enter__ = MagicMock(return_value=fake_client)
        fake_client.__exit__ = MagicMock(return_value=False)

        with patch.object(provider, "_client", return_value=fake_client):
            self.assertEqual(provider.validate("k").value, True)

            fake_client.models.list.side_effect = self._api_err(403)
            self.assertEqual(provider.validate("k").failure, Failure.CREDENTIAL)

            fake_client.models.list.side_effect = RuntimeError("net")
            self.assertEqual(provider.validate("k").failure, Failure.TEMPORARY)

        with patch.object(provider, "_client", return_value=fake_client), patch(
            "app.services.ai.provider.GeminiService"
        ) as svc_cls:
            svc_cls.return_value.summarize.return_value = "summary text"
            self.assertEqual(
                provider.generate("k", "m", "summary", [], [], []).value,
                "summary text",
            )

            svc_cls.return_value.extract_task.return_value = None
            self.assertEqual(
                provider.generate("k", "m", "extract", [], [], []).failure,
                Failure.INVALID_OUTPUT,
            )

            svc_cls.return_value.extract_task.side_effect = ValueError("bad")
            self.assertEqual(
                provider.generate("k", "m", "extract", [], [], []).failure,
                Failure.INVALID_OUTPUT,
            )


class RunRepositoryTests(unittest.TestCase):
    def test_helpers_and_repository(self):
        now = datetime(2026, 1, 1, 12, 0, 0)
        self.assertIsNone(utc_naive(None))
        self.assertEqual(utc_naive("2026-01-01T12:00:00Z"), now)
        self.assertEqual(after_minutes(datetime.max, 10), datetime.max)
        self.assertEqual(scheduled_due(now, 30, None, now), now + timedelta(minutes=30))
        self.assertEqual(scheduled_due(now, 30, now + timedelta(minutes=5), now), now + timedelta(minutes=5))

        conn = MagicMock()
        cursor = conn.cursor.return_value
        conn.__enter__ = MagicMock(return_value=conn)
        conn.__exit__ = MagicMock(return_value=False)
        repo = RunRepository(connection_factory=lambda: conn)

        cursor.fetchone.return_value = None
        repo.verify_ready()

        cursor.fetchone.return_value = (1,)
        with self.assertRaises(ProjectSettingsError):
            repo.verify_ready()

        cursor.description = [
            ("id",), ("auto_summary_enabled",), ("auto_extract_enabled",),
            ("latest_summarization_time",), ("latest_extraction_time",),
            ("auto_summary_interval_minutes",), ("auto_extract_interval_minutes",),
            ("summary_retry_at",), ("extract_retry_at",),
            ("summarization_status",), ("extraction_status",),
            ("ai_run_token",), ("ai_run_expires_at",),
        ]
        cursor.fetchone.return_value = (
            1, True, False, now - timedelta(hours=2), None, 60, 30, None, None, "idle", "idle", None, None
        )
        jobs = repo.due_jobs(1, now)
        self.assertEqual(jobs[0][1], "summary")


class ProjectDispatcherSSEAndSchedulerTests(unittest.IsolatedAsyncioTestCase):
    async def test_sse_managers(self):
        ps = ProjectSchedulerSSEManager()
        q = await ps.connect(1)
        await ps.publish(1)
        self.assertEqual(await q.get(), "notification")
        await ps.disconnect(1, q)

        ss = SummaryStatusSSEManager()
        sq = await ss.connect(1, 2)
        await ss.publish(1, 2, "completed")
        self.assertEqual(await sq.get(), "completed")
        await ss.disconnect(1, 2, sq)

        es = ExtractionStatusSSEManager()
        eq = await es.connect(1, 2)
        await es.publish(1, 2, "idle")
        self.assertEqual(await eq.get(), "idle")
        await es.disconnect(1, 2, eq)

        rs = ReminderSSEManager()
        rq = await rs.connect(1)
        await rs.publish(1)
        self.assertEqual(await rq.get(), "reminder")
        await rs.disconnect(1, rq)

    async def test_dispatcher_events(self):
        from app.services.projects.dispatcher import (
            handle_extraction_status_event,
            handle_project_event,
            handle_summarization_status_event,
        )

        sched = MagicMock()
        with patch("app.services.projects.dispatcher.ProjectService") as ps_cls:
            ps_cls.return_value.get_project = AsyncMock(side_effect=[{"id": 2}, None])
            await handle_project_event(
                [
                    {"project_id": 1, "operation": "DELETE"},
                    {"project_id": 2, "operation": "UPDATE"},
                    {"project_id": 3, "operation": "UPDATE"},
                ],
                sched,
            )
            sched.remove_project.assert_any_call(1)
            sched.remove_project.assert_any_call(3)
            sched.update_project.assert_called_once_with({"id": 2})

            ps_cls.return_value.get_project_members = AsyncMock(return_value=[{"user_id": 7}])
            await handle_summarization_status_event({"project_id": None, "summarization_status": "idle"})
            await handle_summarization_status_event({"project_id": 2, "summarization_status": "unknown"})
            await handle_summarization_status_event({"project_id": 2, "summarization_status": "completed"})

            await handle_extraction_status_event({"project_id": None, "extraction_status": "idle"})
            await handle_extraction_status_event({"project_id": 2, "extraction_status": "unknown"})
            await handle_extraction_status_event({"project_id": 2, "extraction_status": "idle"})

    async def test_project_scheduler_lifecycle(self):
        from app.schemas.project import Project
        from app.services.projects.scheduler import ProjectScheduler

        sched = ProjectScheduler()
        sched.scheduler = MagicMock()
        sched.scheduler.running = True
        sched.scheduler.get_job.return_value = MagicMock()

        sched.start()
        sched.scheduler.start.assert_called_once()

        proj = Project(
            id=1, name="P", server_id="s1", platform="Discord",
            reminder_interval_minutes=60,
            auto_summary_enabled=True, auto_summary_interval_minutes=30,
            auto_extract_enabled=True, auto_extract_interval_minutes=30,
        )
        with patch("app.services.projects.scheduler.project_byo_enabled", return_value=False):
            sched.update_project(proj)

        with patch("app.services.projects.scheduler.project_byo_enabled", return_value=True):
            sched.update_project(proj)
            proj_off = proj.model_copy(update={"auto_summary_enabled": False, "auto_extract_enabled": False})
            sched.update_project(proj_off)

        sched.remove_project(1)

        sched.project_runs = MagicMock()
        sched.project_runs.now.return_value = datetime.now(timezone.utc)
        sched.project_runs.due_jobs = AsyncMock(side_effect=[
            [(datetime.now(timezone.utc) - timedelta(seconds=5), "summary")],
            [],
        ])
        sched.project_runs.run = AsyncMock()
        sched.ai_settings[1] = ("x",)
        await sched._run_ai_job(1)
        sched.project_runs.run.assert_awaited_once_with(1, "summary")

        sched.project_runs.due_jobs = AsyncMock(side_effect=ProjectSettingsError(404, "gone"))
        await sched._run_ai_job(1)


if __name__ == "__main__":
    unittest.main()
