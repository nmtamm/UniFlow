"""Contract tests for summary router, service, and repository."""

import os
import unittest
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.summary import SummaryError
from app.routers.project_ai_run_routes import get_project_runs
from app.routers.summary_router import router
from app.schemas.project import AutoServiceStatus, Project
from app.schemas.summary import ProjectSummary
from app.services.ai.project_runs import RunResult
from app.services.summaries.repository import (
    SummaryError as RepoSummaryError,
    SummaryRepository,
    utc,
)
from app.services.summaries.service import GeneratedSummary, SummaryService
from app.utils.auth_token import create_access_token


NOW = datetime(2026, 11, 13, 12, 30, 0, 123456, tzinfo=timezone.utc)


def _sample_project(**overrides) -> Project:
    fields = dict(
        id=1,
        name="UniFlow",
        server_id="server-1",
        platform="Discord",
        auto_summary_interval_minutes=60,
        auto_extract_interval_minutes=30,
        llm_cooldown_minutes=30,
        reminder_interval_minutes=1440,
        auto_summary_enabled=False,
        auto_extract_enabled=False,
        extraction_status=AutoServiceStatus.IDLE,
        summarization_status=AutoServiceStatus.IDLE,
        max_messages_per_llm_run=10,
    )
    fields.update(overrides)
    return Project(**fields)


class MemorySummaryRepository:
    def __init__(self):
        self.records = [
            ProjectSummary(
                id=1,
                project_id=1,
                checkpoint=NOW - timedelta(hours=2),
                summary="Old summary 1",
            ),
            ProjectSummary(
                id=2,
                project_id=1,
                checkpoint=NOW - timedelta(hours=1),
                summary="Old summary",
            ),
        ]
        self.saves = []
        self.busy = False
        self.closed = False

    @contextmanager
    def connection(self):
        try:
            yield self
        finally:
            self.closed = True

    @contextmanager
    def locked(self, conn, project_id):
        if self.busy:
            raise SummaryError(409, "A summary is already running for this project.")
        self.busy = True
        try:
            yield
        finally:
            self.busy = False

    def get_project_summaries(self, project_id):
        return [r for r in self.records if r.project_id == project_id]

    def save(self, project_id, summary):
        self.saves.append((project_id, summary))
        new_id = len(self.records) + 1
        self.records.append(
            ProjectSummary(
                id=new_id,
                project_id=project_id,
                checkpoint=NOW,
                summary=summary,
            )
        )


class SummaryApiTests(unittest.TestCase):
    def setUp(self):
        self.summary_service = Mock()
        self.summary_service.get_checkpoints = AsyncMock(
            return_value=[
                {
                    "id": 1,
                    "project_id": 1,
                    "checkpoint": (NOW - timedelta(hours=2)).isoformat(),
                    "summary": "Old summary 1",
                    "is_latest": False,
                },
                {
                    "id": 2,
                    "project_id": 1,
                    "checkpoint": (NOW - timedelta(hours=1)).isoformat(),
                    "summary": "Old summary",
                    "is_latest": True,
                },
            ]
        )
        self.summary_service.summarize = AsyncMock(
            return_value=[GeneratedSummary("Updated summary", "test-model", 42)]
        )

        self.project_service = Mock()
        self.project_service.get_project = AsyncMock(
            side_effect=[
                _sample_project(summarization_status=AutoServiceStatus.IDLE),
                _sample_project(summarization_status=AutoServiceStatus.COMPLETED),
            ]
        )
        self.project_service.llm_call_enabled = AsyncMock(return_value=True)
        self.project_service.get_project_id = AsyncMock(return_value=1)
        self.project_service.get_project_members = AsyncMock(
            return_value=[{"user_id": 5, "messaging_account_id": "tg-100"}]
        )

        self.summary_patcher = patch(
            "app.routers.summary_router.SummaryService",
            return_value=self.summary_service,
        )
        self.project_patcher = patch(
            "app.routers.summary_router.ProjectService",
            return_value=self.project_service,
        )
        self.summary_patcher.start()
        self.project_patcher.start()
        self.addCleanup(self.summary_patcher.stop)
        self.addCleanup(self.project_patcher.stop)

        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def test_get_checkpoints_returns_chronological_list(self):
        response = self.client.get("/api/5/projects/1/summary/checkpoints")

        self.assertEqual(response.status_code, 200)
        checkpoints = response.json()
        self.assertEqual(len(checkpoints), 2)
        self.assertEqual(checkpoints[0]["id"], 1)
        self.assertFalse(checkpoints[0]["is_latest"])
        self.assertEqual(checkpoints[1]["id"], 2)
        self.assertTrue(checkpoints[1]["is_latest"])
        self.summary_service.get_checkpoints.assert_awaited_once_with(1)

    def test_get_telegram_summary_checkpoints_checks_project_and_membership(self):
        response = self.client.get(
            "/api/summaries",
            params={"messaging_account_id": "tg-100", "server_id": "-100123"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 2)

        self.project_service.get_project = AsyncMock(
            return_value=_sample_project(summarization_status=AutoServiceStatus.IDLE)
        )
        forbidden = self.client.get(
            "/api/summaries",
            params={"messaging_account_id": "outsider", "server_id": "-100123"},
        )
        self.assertEqual(forbidden.status_code, 403)

        self.project_service.get_project = AsyncMock(return_value=None)
        missing = self.client.get(
            "/api/summaries",
            params={"messaging_account_id": "tg-100", "server_id": "-100123"},
        )
        self.assertEqual(missing.status_code, 404)

    def test_summarize_byo_mode_delegates_to_project_runs_and_enforces_user(self):
        runs = Mock()
        runs.now.return_value = NOW
        runs.run = AsyncMock(
            return_value=RunResult(
                "idle", "Cooldown.", "cooldown", NOW + timedelta(seconds=90)
            )
        )
        self.app.dependency_overrides[get_project_runs] = lambda: runs
        headers = {"Authorization": f"Bearer {create_access_token(5)}"}

        with patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "true"}):
            ok = self.client.post("/api/5/projects/1/summarize", headers=headers)
            forged = self.client.post("/api/6/projects/1/summarize", headers=headers)

        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["reason"], "cooldown")
        self.assertEqual(ok.headers["Retry-After"], "90")
        self.assertEqual(forged.status_code, 403)

    def test_summarize_legacy_mode_handles_success_and_skips(self):
        with (
            patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}),
            patch("app.routers.summary_router.GEMINI_API_KEYS", ["key-1", "key-2"]),
            patch("app.routers.summary_router.genai.Client") as client_cls,
        ):
            response = self.client.post("/api/5/projects/1/summarize")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "completed")
        client_cls.assert_called_once_with(
            api_key="key-1",
            http_options={"timeout": 25000, "retry_options": {"attempts": 1}},
        )
        self.summary_service.summarize.assert_awaited_once()

    def test_summarize_legacy_mode_skips_when_llm_restricted_or_processing(self):
        self.project_service.get_project = AsyncMock(
            return_value=_sample_project(summarization_status=AutoServiceStatus.IDLE)
        )
        self.project_service.llm_call_enabled = AsyncMock(return_value=False)
        with patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}):
            skipped = self.client.post("/api/5/projects/1/summarize")
        self.assertEqual(skipped.status_code, 200)
        self.assertIn("restrictions", skipped.json()["message"])
        self.summary_service.summarize.assert_not_awaited()

        self.project_service.llm_call_enabled = AsyncMock(return_value=True)
        self.project_service.get_project = AsyncMock(
            return_value=_sample_project(
                summarization_status=AutoServiceStatus.PROCESSING
            )
        )
        with patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}):
            processing = self.client.post("/api/5/projects/1/summarize")
        self.assertEqual(processing.status_code, 200)
        self.assertEqual(processing.json()["status"], "processing")
        self.summary_service.summarize.assert_not_awaited()

    def test_summarize_legacy_mode_retries_503_and_reports_failed_when_all_fail(self):
        self.project_service.get_project = AsyncMock(
            return_value=_sample_project(summarization_status=AutoServiceStatus.IDLE)
        )
        self.summary_service.summarize = AsyncMock(
            side_effect=SummaryError(503, "Model overloaded")
        )
        with (
            patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}),
            patch("app.routers.summary_router.GEMINI_API_KEYS", ["key-1", "key-2"]),
            patch("app.routers.summary_router.genai.Client") as client_cls,
        ):
            failed = self.client.post("/api/5/projects/1/summarize")

        self.assertEqual(failed.status_code, 200)
        self.assertEqual(failed.json()["status"], "failed")
        self.assertEqual(client_cls.call_count, 2)

    def test_invalid_project_id_is_rejected(self):
        headers = {"Authorization": f"Bearer {create_access_token(5)}"}
        for project_id in ("abc", "0", "-1", "2147483648"):
            self.assertEqual(
                self.client.post(
                    f"/api/5/projects/{project_id}/summarize",
                    headers=headers,
                ).status_code,
                422,
            )


class SummaryServiceTests(unittest.IsolatedAsyncioTestCase):
    def test_service_defaults_to_summary_repository(self):
        service = SummaryService()

        self.assertIsInstance(service.backend, SummaryRepository)

    async def test_get_checkpoints_marks_only_latest_timestamp(self):
        repo = MemorySummaryRepository()
        service = SummaryService(backend=repo, clock=lambda: NOW)

        checkpoints = await service.get_checkpoints(1)

        self.assertEqual(len(checkpoints), 2)
        self.assertFalse(checkpoints[0].is_latest)
        self.assertTrue(checkpoints[1].is_latest)

    async def test_summarize_batches_messages_saves_summaries_and_updates_status(self):
        repo = MemorySummaryRepository()
        service = SummaryService(backend=repo, clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = _sample_project(
            max_messages_per_llm_run=2
        )
        service.external_services = Mock()
        service.external_services.gemini.summarize.side_effect = [
            SimpleNamespace(text="Batch 1 summary"),
            SimpleNamespace(text="Batch 2 summary"),
        ]
        messages = [
            {"id": "1", "content": "msg 1", "timestamp": "2026-11-13T10:00:00"},
            {"id": "2", "content": "msg 2", "timestamp": "2026-11-13T10:05:00"},
            {"id": "3", "content": "msg 3", "timestamp": "2026-11-13T10:10:00"},
        ]

        with patch("app.services.summaries.service.MessagingService") as messaging_cls:
            messaging_cls.return_value.get_discord_messages = AsyncMock(
                return_value=messages
            )
            result = await service.summarize(Mock(), 1)

        self.assertEqual(len(result), 2)
        self.assertEqual(
            repo.saves,
            [
                (1, "Batch 1 summary"),
                (1, "Batch 2 summary"),
            ],
        )
        self.assertTrue(repo.closed)
        self.assertFalse(repo.busy)
        service.database_services.projects.update_latest_summarization_time.assert_called_once_with(
            "server-1"
        )
        service.database_services.projects.update_project_summarization_status.assert_any_call(
            1, AutoServiceStatus.PROCESSING
        )
        service.database_services.projects.update_project_summarization_status.assert_any_call(
            1, AutoServiceStatus.COMPLETED
        )


class SummaryRepositoryTests(unittest.TestCase):
    def test_get_project_summaries_returns_models_with_utc_checkpoints(self):
        conn = Mock()
        conn.cursor.return_value.fetchall.return_value = [
            (1, NOW.replace(tzinfo=None), "Saved summary", 1)
        ]
        summaries = SummaryRepository(lambda: conn).get_project_summaries(1)
        self.assertEqual(len(summaries), 1)
        self.assertEqual(summaries[0].checkpoint, NOW)
        self.assertEqual(summaries[0].summary, "Saved summary")
        self.assertEqual(conn.cursor.return_value.execute.call_args.args[1], 1)

    def test_unavailable_database(self):
        repo = SummaryRepository(lambda: None)
        with self.assertRaises(RepoSummaryError) as error:
            with repo.connection():
                pass
        self.assertEqual(error.exception.status_code, 503)

    def test_connection_closes_after_failure(self):
        conn = Mock()
        repo = SummaryRepository(lambda: conn)
        with self.assertRaises(RuntimeError):
            with repo.connection():
                raise RuntimeError("failed")
        conn.close.assert_called_once()

    def test_lock_is_released_after_failure(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        cursor.fetchone.return_value = (0,)
        with self.assertRaises(RuntimeError):
            with SummaryRepository().locked(conn, 1):
                raise RuntimeError("failed")
        self.assertIn("sp_releaseapplock", cursor.execute.call_args.args[0])

    def test_failed_lock_does_not_release_another_requests_lock(self):
        conn = Mock()
        conn.cursor.return_value.fetchone.return_value = (-1,)
        with self.assertRaises(RepoSummaryError):
            with SummaryRepository().locked(conn, 1):
                self.fail("Lock should not be acquired")
        self.assertEqual(conn.cursor.return_value.execute.call_count, 1)

    def test_save_uses_parameterized_insert_without_setting_checkpoint(self):
        conn = Mock()
        SummaryRepository(lambda: conn).save(1, "Summary ' with quotes")
        call_args = conn.cursor.return_value.execute.call_args.args
        self.assertIn("INSERT INTO [Summary]", call_args[0])
        self.assertNotIn("[checkpoint]", call_args[0])
        self.assertEqual(call_args[1:], ("Summary ' with quotes", 1))
        conn.close.assert_called_once()

    def test_checkpoint_normalized_to_utc(self):
        self.assertEqual(utc("2026-11-13T19:30:00+07:00"), NOW.replace(microsecond=0))
        self.assertEqual(
            utc(datetime(2026, 11, 13, 12, 30)), NOW.replace(microsecond=0)
        )


if __name__ == "__main__":
    unittest.main()
