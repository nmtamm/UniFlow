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
