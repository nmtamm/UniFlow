"""Unit tests for AI Summary across Gemini, Service, Router, Repository, and Discord Bot."""

import os
import unittest
from contextlib import contextmanager
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.discord_bot.commands.summary import get_all_summaries, get_summary
from app.error.summary import SummaryError
from app.routers.summary_router import router
from app.schemas.project import AutoServiceStatus, Project
from app.schemas.summary import GeneratedSummary, ProjectSummary
from app.services.ai.gemini import GeminiService
from app.services.summaries.repository import (
    SummaryError as RepoSummaryError,
    SummaryRepository,
    utc,
)
from app.services.summaries.service import SummaryService

NOW = datetime(2026, 11, 13, 12, 30, 0, tzinfo=timezone.utc)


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


class _DummyBackend:
    def __init__(self, records=None):
        self.records = list(records or [])
        self.saves = []

    @contextmanager
    def connection(self):
        yield self

    @contextmanager
    def locked(self, conn, project_id):
        yield

    def save(self, project_id, summary):
        self.saves.append((project_id, summary))

    def get_project_summaries(self, project_id):
        return [r for r in self.records if r.project_id == project_id]


class GeminiSummarizeUnitTests(unittest.TestCase):
    def test_summarize_builds_prompt_with_previous_summary_and_parses_tokens(self):
        service = GeminiService(models=["gemini-test"])
        client = Mock()
        client.models.generate_content.return_value = SimpleNamespace(
            text="  # New Summary  ",
            usage_metadata=SimpleNamespace(total_token_count=128),
        )
        messages = [
            {"timestamp": "2026-11-13T10:00:00Z", "content": "  Shipped API  "},
            {"timestamp": "2026-11-13T10:05:00Z", "content": "Blocked on DB"},
        ]

        result = service.summarize(client, messages, "  Old context  ")

        self.assertEqual(
            result,
            GeneratedSummary(
                text="# New Summary",
                model="gemini-test",
                tokens_used=128,
            ),
        )
        call_kwargs = client.models.generate_content.call_args.kwargs
        self.assertEqual(call_kwargs["model"], "gemini-test")
        prompt = call_kwargs["contents"]
        self.assertIn("## Previous Summary\nOld context", prompt)
        self.assertIn("- [2026-11-13T10:00:00Z] Shipped API", prompt)
        self.assertIn("- [2026-11-13T10:05:00Z] Blocked on DB", prompt)

    def test_summarize_first_run_without_previous_summary(self):
        service = GeminiService(models=["gemini-test"])
        client = Mock()
        client.models.generate_content.return_value = SimpleNamespace(
            text="First summary",
            usage_metadata=None,
        )

        result = service.summarize(client, [], None)

        self.assertEqual(
            result,
            GeneratedSummary(text="First summary", model="gemini-test", tokens_used=0),
        )
        prompt = client.models.generate_content.call_args.kwargs["contents"]
        self.assertIn("## Previous Summary\nNone (first summary).", prompt)

    def test_summarize_prompt_includes_valid_style_instruction(self):
        """The default summary prompt must contain an explicit style instruction."""
        service = GeminiService(models=["gemini-test"])
        client = Mock()
        client.models.generate_content.return_value = SimpleNamespace(
            text="Summary",
            usage_metadata=None,
        )

        service.summarize(client, [{"timestamp": "t", "content": "msg"}], None)

        prompt = client.models.generate_content.call_args.kwargs["contents"]
        self.assertNotIn("Style instruction: None", prompt)
        self.assertIn("Style instruction: Provide a clear, structured Markdown summary.", prompt)

    def test_summarize_falls_back_to_next_model_when_non_strict(self):
        service = GeminiService(models=["m1", "m2"], strict=False)
        client = Mock()
        client.models.generate_content.side_effect = [
            RuntimeError("503 overloaded"),
            SimpleNamespace(
                text="Fallback summary",
                usage_metadata=SimpleNamespace(total_token_count=55),
            ),
        ]

        result = service.summarize(client, [{"timestamp": "t", "content": "hi"}], None)

        self.assertEqual(
            result,
            GeneratedSummary(text="Fallback summary", model="m2", tokens_used=55),
        )
        self.assertEqual(client.models.generate_content.call_count, 2)

    def test_summarize_strict_mode_raises_immediately_on_error(self):
        service = GeminiService(models=["m1", "m2"], strict=True)
        client = Mock()
        client.models.generate_content.side_effect = RuntimeError("fatal error")

        with self.assertRaises(RuntimeError):
            service.summarize(client, [{"timestamp": "t", "content": "hi"}], None)

        self.assertEqual(client.models.generate_content.call_count, 1)

    def test_summarize_strict_mode_raises_on_empty_text(self):
        service = GeminiService(models=["m1"], strict=True)
        client = Mock()
        client.models.generate_content.return_value = SimpleNamespace(
            text="   ",
            usage_metadata=None,
        )

        with self.assertRaisesRegex(ValueError, "Empty summary."):
            service.summarize(client, [{"timestamp": "t", "content": "hi"}], None)

    def test_summarize_returns_none_when_all_models_fail(self):
        service = GeminiService(models=["m1", "m2"], strict=False)
        client = Mock()
        client.models.generate_content.side_effect = RuntimeError("offline")

        result = service.summarize(client, [{"timestamp": "t", "content": "hi"}], None)

        self.assertIsNone(result)
        self.assertEqual(client.models.generate_content.call_count, 2)


class SummaryServiceUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_get_checkpoints_returns_empty_list_when_no_summaries(self):
        service = SummaryService(backend=_DummyBackend([]), clock=lambda: NOW)

        checkpoints = await service.get_checkpoints(1)

        self.assertEqual(checkpoints, [])

    async def test_summarize_telegram_platform_uses_sync_telegram_messages(self):
        backend = _DummyBackend()
        service = SummaryService(backend=backend, clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = _sample_project(
            platform="Telegram",
            server_id="-100999",
            max_messages_per_llm_run=5,
        )
        service.external_services = Mock()
        service.external_services.gemini.summarize.return_value = SimpleNamespace(
            text="Telegram summary"
        )
        tg_messages = [{"id": "1", "content": "hello", "timestamp": "2026-11-13T10:00:00"}]

        with patch("app.services.summaries.service.MessagingService") as messaging_cls:
            messaging_cls.return_value.get_telegram_messages = AsyncMock(
                return_value=tg_messages
            )
            result = await service.summarize(Mock(), 1)

        self.assertEqual(len(result), 1)
        self.assertEqual(backend.saves, [(1, "Telegram summary")])
        messaging_cls.return_value.get_telegram_messages.assert_awaited_once_with(
            "-100999", None
        )
        service.database_services.projects.update_latest_summarization_time.assert_called_once_with(
            "-100999"
        )
        service.database_services.projects.update_project_summarization_status.assert_any_call(
            1, AutoServiceStatus.COMPLETED
        )

    async def test_summarize_raises_when_project_not_found(self):
        service = SummaryService(backend=_DummyBackend(), clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = None

        with self.assertRaisesRegex(ValueError, "Project with ID 99 not found."):
            await service.summarize(Mock(), 99)

    async def test_summarize_raises_when_platform_missing_or_unsupported(self):
        service = SummaryService(backend=_DummyBackend(), clock=lambda: NOW)
        service.database_services = Mock()

        service.database_services.projects.get_project.return_value = SimpleNamespace(
            id=1, platform=None
        )
        with self.assertRaisesRegex(ValueError, "Server with ID 1 not found."):
            await service.summarize(Mock(), 1)

        service.database_services.projects.get_project.return_value = _sample_project(
            platform="Slack"
        )
        with self.assertRaisesRegex(ValueError, "Unsupported messaging platform: Slack"):
            await service.summarize(Mock(), 1)

    async def test_summarize_handles_zero_messages_and_skips_none_batch(self):
        backend = _DummyBackend()
        service = SummaryService(backend=backend, clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = _sample_project(
            max_messages_per_llm_run=2
        )
        service.external_services = Mock()

        with patch("app.services.summaries.service.MessagingService") as messaging_cls:
            messaging_cls.return_value.get_discord_messages = AsyncMock(return_value=[])
            empty_result = await service.summarize(Mock(), 1)

        self.assertEqual(empty_result, [])
        self.assertEqual(backend.saves, [])
        service.external_services.gemini.summarize.assert_not_called()

        messages = [
            {"id": "1", "content": "m1", "timestamp": "t1"},
            {"id": "2", "content": "m2", "timestamp": "t2"},
            {"id": "3", "content": "m3", "timestamp": "t3"},
        ]
        service.external_services.gemini.summarize.side_effect = [
            None,
            SimpleNamespace(text="Batch 2"),
        ]
        with patch("app.services.summaries.service.MessagingService") as messaging_cls:
            messaging_cls.return_value.get_discord_messages = AsyncMock(
                return_value=messages
            )
            partial_result = await service.summarize(Mock(), 1)

        self.assertEqual(len(partial_result), 1)
        self.assertEqual(backend.saves, [(1, "Batch 2")])

    async def test_get_status_returns_project_summarization_status(self):
        """Await the repository lookup before reading the summarization status."""
        service = SummaryService(backend=_DummyBackend(), clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = _sample_project(
            summarization_status=AutoServiceStatus.IDLE
        )

        status_value = await service.get_status(1)

        self.assertEqual(status_value, AutoServiceStatus.IDLE)
        service.database_services.projects.get_project.assert_called_once_with(1)

    async def test_get_status_raises_404_when_project_not_found(self):
        service = SummaryService(backend=_DummyBackend(), clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = None

        with self.assertRaises(SummaryError) as ctx:
            await service.get_status(999)

        self.assertEqual(ctx.exception.status_code, 404)
        service.database_services.projects.get_project.assert_called_once_with(999)

    async def test_summarize_resets_status_on_mid_run_exception(self):
        """Known Defect #3: status remains PROCESSING if gemini.summarize raises mid-run."""
        service = SummaryService(backend=_DummyBackend(), clock=lambda: NOW)
        service.database_services = Mock()
        service.database_services.projects.get_project.return_value = _sample_project()
        service.external_services = Mock()
        service.external_services.gemini.summarize.side_effect = RuntimeError("boom")

        with patch("app.services.summaries.service.MessagingService") as messaging_cls:
            messaging_cls.return_value.get_discord_messages = AsyncMock(
                return_value=[{"id": "1", "content": "m1", "timestamp": "t1"}]
            )
            with self.assertRaises(RuntimeError):
                await service.summarize(Mock(), 1)

        status_calls = [
            call.args[1]
            for call in service.database_services.projects.update_project_summarization_status.call_args_list
        ]
        self.assertTrue(
            AutoServiceStatus.FAILED in status_calls
            or AutoServiceStatus.IDLE in status_calls,
            f"Expected FAILED or IDLE status reset, got: {status_calls}",
        )


class SummaryRouterUnitTests(unittest.TestCase):
    def setUp(self):
        self.summary_service = Mock()
        self.project_service = Mock()
        self.project_service.get_project = AsyncMock(
            return_value=_sample_project(summarization_status=AutoServiceStatus.IDLE)
        )
        self.project_service.llm_call_enabled = AsyncMock(return_value=True)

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
        self.client = TestClient(self.app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def test_legacy_summarize_returns_404_when_project_not_found(self):
        self.project_service.get_project = AsyncMock(return_value=None)

        with patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}):
            response = self.client.post("/api/5/projects/999/summarize")

        self.assertEqual(response.status_code, 404)

    def test_legacy_summarize_succeeds_on_second_key_after_503(self):
        self.project_service.get_project = AsyncMock(
            side_effect=[
                _sample_project(summarization_status=AutoServiceStatus.IDLE),
                _sample_project(summarization_status=AutoServiceStatus.COMPLETED),
            ]
        )
        self.summary_service.summarize = AsyncMock(
            side_effect=[
                SummaryError(503, "Model overloaded"),
                [GeneratedSummary(text="Recovered", model="m", tokens_used=10)],
            ]
        )

        with (
            patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}),
            patch("app.routers.summary_router.GEMINI_API_KEYS", ["key-1", "key-2"]),
            patch("app.routers.summary_router.genai.Client") as client_cls,
        ):
            response = self.client.post("/api/5/projects/1/summarize")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "completed")
        self.assertEqual(client_cls.call_count, 2)

    def test_legacy_summarize_does_not_retry_next_key_on_non_503_error(self):
        """Known Defect #4: non-503 SummaryError still loops to the next Gemini key."""
        self.summary_service.summarize = AsyncMock(
            side_effect=SummaryError(409, "A summary is already running.")
        )

        with (
            patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}),
            patch("app.routers.summary_router.GEMINI_API_KEYS", ["key-1", "key-2"]),
            patch("app.routers.summary_router.genai.Client") as client_cls,
        ):
            self.client.post("/api/5/projects/1/summarize")

        self.assertEqual(client_cls.call_count, 1)

    def test_legacy_summarize_handles_repository_summary_error(self):
        """Known Defect #5: repository.SummaryError is a separate class and leaks as HTTP 500."""
        self.summary_service.summarize = AsyncMock(
            side_effect=RepoSummaryError(503, "Database is unavailable.")
        )

        with (
            patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}),
            patch("app.routers.summary_router.GEMINI_API_KEYS", ["key-1"]),
            patch("app.routers.summary_router.genai.Client"),
        ):
            response = self.client.post("/api/5/projects/1/summarize")

        self.assertNotEqual(response.status_code, 500)


class SummaryRepositoryEdgeUnitTests(unittest.TestCase):
    def test_get_project_summaries_wraps_db_exception_as_500(self):
        conn = Mock()
        conn.cursor.return_value.execute.side_effect = RuntimeError("sql error")

        with self.assertRaises(RepoSummaryError) as ctx:
            SummaryRepository(lambda: conn).get_project_summaries(1)

        self.assertEqual(ctx.exception.status_code, 500)

    def test_get_project_summaries_raises_503_when_db_unavailable(self):
        """Known Defect #6: returns None instead of raising SummaryError(503) when conn is None."""
        with self.assertRaises(RepoSummaryError) as ctx:
            SummaryRepository(lambda: None).get_project_summaries(1)

        self.assertEqual(ctx.exception.status_code, 503)

    def test_utc_handles_none_and_z_suffix(self):
        self.assertIsNone(utc(None))
        self.assertEqual(utc("2026-11-13T12:30:00Z"), NOW)


class DiscordSummaryCommandsUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_get_summary_valid_index_sends_formatted_message(self):
        interaction = Mock()
        interaction.guild = SimpleNamespace(id=12345)
        interaction.user = SimpleNamespace(id=99)
        interaction.response = SimpleNamespace(send_message=AsyncMock())

        project_svc = Mock()
        project_svc.get_project_id = AsyncMock(return_value=1)
        summary_svc = Mock()
        summary_svc.get_checkpoints = AsyncMock(
            return_value=[
                ProjectSummary(
                    id=10,
                    project_id=1,
                    checkpoint=NOW,
                    summary="Sprint 1 done",
                )
            ]
        )

        with (
            patch("app.discord_bot.commands.summary.ProjectService", return_value=project_svc),
            patch("app.discord_bot.commands.summary.SummaryService", return_value=summary_svc),
        ):
            await get_summary.callback(interaction, 1)

        interaction.response.send_message.assert_awaited_once()
        sent = interaction.response.send_message.call_args.args[0]
        self.assertIn("Summary 1:", sent)
        self.assertIn("Sprint 1 done", sent)

    async def test_get_summary_out_of_range_sends_error(self):
        interaction = Mock()
        interaction.guild = SimpleNamespace(id=12345)
        interaction.user = SimpleNamespace(id=99)
        interaction.response = SimpleNamespace(send_message=AsyncMock())

        project_svc = Mock()
        project_svc.get_project_id = AsyncMock(return_value=1)
        summary_svc = Mock()
        summary_svc.get_checkpoints = AsyncMock(
            return_value=[
                ProjectSummary(id=10, project_id=1, checkpoint=NOW, summary="Only one")
            ]
        )

        with (
            patch("app.discord_bot.commands.summary.ProjectService", return_value=project_svc),
            patch("app.discord_bot.commands.summary.SummaryService", return_value=summary_svc),
        ):
            await get_summary.callback(interaction, 0)
            await get_summary.callback(interaction, 2)

        self.assertEqual(interaction.response.send_message.await_count, 2)
        for call in interaction.response.send_message.await_args_list:
            self.assertIn("Invalid summary number", call.args[0])

    async def test_get_all_summaries_lists_checkpoints_and_handles_empty(self):
        interaction = Mock()
        interaction.guild = SimpleNamespace(id=12345)
        interaction.user = SimpleNamespace(id=99)
        interaction.response = SimpleNamespace(send_message=AsyncMock())

        project_svc = Mock()
        project_svc.get_project_id = AsyncMock(return_value=1)
        summary_svc = Mock()
        summary_svc.get_checkpoints = AsyncMock(
            side_effect=[
                [
                    ProjectSummary(id=1, project_id=1, checkpoint=NOW, summary="S1"),
                    ProjectSummary(id=2, project_id=1, checkpoint=NOW, summary="S2"),
                ],
                [],
            ]
        )

        with (
            patch("app.discord_bot.commands.summary.ProjectService", return_value=project_svc),
            patch("app.discord_bot.commands.summary.SummaryService", return_value=summary_svc),
        ):
            await get_all_summaries.callback(interaction)
            await get_all_summaries.callback(interaction)

        first_msg = interaction.response.send_message.await_args_list[0].args[0]
        second_msg = interaction.response.send_message.await_args_list[1].args[0]
        self.assertIn("1. ", first_msg)
        self.assertIn("2. ", first_msg)
        self.assertEqual(second_msg, "No summaries available for this project.")


if __name__ == "__main__":
    unittest.main()
