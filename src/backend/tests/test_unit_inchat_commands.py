"""Automated Unit Tests: In-Chat Command Execution (Discord slash commands + Backend chat APIs)."""

import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.discord_bot.commands import summary as discord_summary_cmds
from app.discord_bot.commands import task as discord_task_cmds
from app.routers.summary_router import router as summary_router
from app.routers.task_router import router as task_router
from app.schemas.summary import SummaryCheckpointResponse
from app.services.projects.service import ProjectService
from app.services.summaries.service import SummaryService
from app.services.tasks.service import TaskService


def _fake_interaction(user_id=111, user_name="alice", guild_id=999):
    interaction = MagicMock()
    interaction.user = SimpleNamespace(id=user_id, name=user_name)
    interaction.guild = SimpleNamespace(id=guild_id)
    interaction.response = MagicMock()
    interaction.response.send_message = AsyncMock()
    return interaction


class TaskServiceInChatUnitTests(unittest.IsolatedAsyncioTestCase):
    """Unit tests for TaskService.get_tasks used by both Discord and Telegram commands."""

    def _build_service(self):
        backend = MagicMock()
        service = TaskService(backend=backend)
        service.database_services = MagicMock()
        return service, backend

    async def test_dm_context_without_server_id_returns_server_only_notice(self):
        service, _ = self._build_service()
        msg = await service.get_tasks("acc-1", "")
        self.assertEqual(msg, "This command can only be used in a server.")

    async def test_unlinked_messaging_account_returns_not_associated_notice(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_id_by_messaging_account.return_value = None

        msg = await service.get_tasks("acc-unknown", "srv-1")

        self.assertEqual(
            msg, "You are not associated with any project. Please join a project first."
        )
        backend.get_tasks.assert_not_called()

    async def test_user_with_no_tasks_returns_empty_notice(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_id_by_messaging_account.return_value = 5
        service.database_services.projects.get_project_id.return_value = 1
        backend.get_tasks.return_value = []

        msg = await service.get_tasks("acc-5", "srv-1")
        self.assertEqual(msg, "You have no tasks assigned.")

    async def test_status_filter_matches_and_empty_status_filter(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_id_by_messaging_account.return_value = 5
        service.database_services.projects.get_project_id.return_value = 1
        backend.get_tasks.return_value = [
            {"id": 1, "title": "T1", "description": "D1", "due_date": "2026-12-20", "status": "to-do"},
            {"id": 2, "title": "T2", "description": "D2", "due_date": "2026-12-21", "status": "done"},
        ]

        todo_msg = await service.get_tasks("acc-5", "srv-1", status="to-do")
        self.assertEqual(todo_msg, "Your to-do tasks:\n1: T1\nD1\nDeadline: 2026-12-20")

        review_msg = await service.get_tasks("acc-5", "srv-1", status="in-review")
        self.assertEqual(review_msg, "You have no in-review tasks.")

    async def test_bva_truncates_output_exceeding_2000_characters(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_id_by_messaging_account.return_value = 5
        service.database_services.projects.get_project_id.return_value = 1
        backend.get_tasks.return_value = [
            {
                "id": i,
                "title": f"Task {i}",
                "description": "X" * 200,
                "due_date": "2026-12-30",
                "status": "on-going",
            }
            for i in range(1, 16)
        ]

        all_msg = await service.get_tasks("acc-5", "srv-1")
        self.assertIn("Please check the task board for more tasks.", all_msg)
        self.assertIn("10: Task 10", all_msg)
        self.assertNotIn("11: Task 11", all_msg)

        filtered_msg = await service.get_tasks("acc-5", "srv-1", status="on-going")
        self.assertTrue(filtered_msg.startswith("Your on-going tasks:\n"))
        self.assertIn("Please check the task board for more tasks.", filtered_msg)
        self.assertNotIn("11: Task 11", filtered_msg)


class DiscordSlashCommandsUnitTests(unittest.IsolatedAsyncioTestCase):
    """Unit tests for Discord slash command callbacks in app.discord_bot.commands."""

    async def test_hello_command_greets_user(self):
        interaction = _fake_interaction(user_name="tunako")
        await discord_task_cmds.hello.callback(interaction)
        interaction.response.send_message.assert_awaited_once_with("Hello, tunako!")

    async def test_task_slash_commands_forward_exact_status_filters(self):
        cases = [
            (discord_task_cmds.get_tasks, None),
            (discord_task_cmds.get_pending_tasks, "pending-accept"),
            (discord_task_cmds.get_todo_tasks, "to-do"),
            (discord_task_cmds.get_in_progress_tasks, "on-going"),
            (discord_task_cmds.get_in_review_tasks, "in-review"),
            (discord_task_cmds.get_done_tasks, "done"),
        ]
        for cmd, expected_status in cases:
            with self.subTest(command=cmd.name):
                interaction = _fake_interaction(user_id=42, guild_id=888)
                with patch.object(
                    TaskService, "get_tasks", new=AsyncMock(return_value="formatted-tasks")
                ) as mock_get:
                    await cmd.callback(interaction)

                if expected_status is None:
                    mock_get.assert_awaited_once_with("42", "888")
                else:
                    mock_get.assert_awaited_once_with("42", "888", status=expected_status)
                interaction.response.send_message.assert_awaited_once_with("formatted-tasks")

    async def test_summaries_command_handles_empty_and_populated_checkpoints(self):
        interaction_empty = _fake_interaction(guild_id=777)
        with (
            patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=1)),
            patch.object(SummaryService, "get_checkpoints", new=AsyncMock(return_value=[])),
        ):
            await discord_summary_cmds.get_all_summaries.callback(interaction_empty)
        interaction_empty.response.send_message.assert_awaited_once_with(
            "No summaries available for this project."
        )

        cp1 = SummaryCheckpointResponse(
            id=1,
            project_id=1,
            checkpoint=datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc),
            summary="Sprint 1 recap",
            is_latest=False,
        )
        cp2 = SummaryCheckpointResponse(
            id=2,
            project_id=1,
            checkpoint=datetime(2026, 12, 11, 9, 0, tzinfo=timezone.utc),
            summary="Sprint 2 recap",
            is_latest=True,
        )
        interaction_full = _fake_interaction(guild_id=777)
        with (
            patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=1)),
            patch.object(SummaryService, "get_checkpoints", new=AsyncMock(return_value=[cp1, cp2])),
        ):
            await discord_summary_cmds.get_all_summaries.callback(interaction_full)
        sent = interaction_full.response.send_message.await_args.args[0]
        self.assertTrue(sent.startswith("Summaries:\n1. "))
        self.assertIn("\n2. ", sent)

    async def test_summary_command_bva_invalid_and_valid_indices(self):
        cp1 = SummaryCheckpointResponse(
            id=1,
            project_id=1,
            checkpoint=datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc),
            summary="First summary body",
            is_latest=False,
        )
        cp2 = SummaryCheckpointResponse(
            id=2,
            project_id=1,
            checkpoint=datetime(2026, 12, 11, 9, 0, tzinfo=timezone.utc),
            summary="Second summary body",
            is_latest=True,
        )

        # Boundary invalid: 0, -1, 3
        for bad_num in (0, -1, 3):
            with self.subTest(summary_number=bad_num):
                interaction = _fake_interaction(guild_id=777)
                with (
                    patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=1)),
                    patch.object(SummaryService, "get_checkpoints", new=AsyncMock(return_value=[cp1, cp2])),
                ):
                    await discord_summary_cmds.get_summary.callback(interaction, bad_num)
                interaction.response.send_message.assert_awaited_once_with(
                    "Invalid summary number. Please choose a number between 1 and 2."
                )

        # Boundary valid: 1 and 2
        for valid_num, expected_body in ((1, "First summary body"), (2, "Second summary body")):
            with self.subTest(summary_number=valid_num):
                interaction = _fake_interaction(guild_id=777)
                with (
                    patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=1)),
                    patch.object(SummaryService, "get_checkpoints", new=AsyncMock(return_value=[cp1, cp2])),
                ):
                    await discord_summary_cmds.get_summary.callback(interaction, valid_num)
                sent = interaction.response.send_message.await_args.args[0]
                self.assertTrue(sent.startswith(f"Summary {valid_num}: "))
                self.assertIn(expected_body, sent)


class InChatBackendEndpointsUnitTests(unittest.TestCase):
    """Unit tests for /api/tasks and /api/summaries routes consumed by Telegram bot."""

    def setUp(self):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.include_router(summary_router, prefix="/api")
        self.client = TestClient(app)

    def test_get_tasks_route_forwards_query_params(self):
        with patch.object(
            TaskService, "get_tasks", new=AsyncMock(return_value="Your to-do tasks:\n1: A")
        ) as mock_get:
            res = self.client.get(
                "/api/tasks",
                params={"messaging_account_id": "tg-1", "server_id": "-1001", "status": "to-do"},
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), "Your to-do tasks:\n1: A")
        mock_get.assert_awaited_once_with("tg-1", "-1001", "to-do")

    def test_get_telegram_summaries_404_when_project_missing(self):
        with (
            patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=None)),
            patch.object(ProjectService, "get_project", new=AsyncMock(return_value=None)),
        ):
            res = self.client.get(
                "/api/summaries",
                params={"messaging_account_id": "tg-1", "server_id": "-9999"},
            )
        self.assertEqual(res.status_code, 404)

    def test_get_telegram_summaries_403_when_user_not_project_member(self):
        with (
            patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=1)),
            patch.object(ProjectService, "get_project", new=AsyncMock(return_value=SimpleNamespace(id=1))),
            patch.object(
                ProjectService,
                "get_project_members",
                new=AsyncMock(return_value=[{"messaging_account_id": "tg-other"}]),
            ),
        ):
            res = self.client.get(
                "/api/summaries",
                params={"messaging_account_id": "tg-intruder", "server_id": "-1001"},
            )
        self.assertEqual(res.status_code, 403)

    def test_get_telegram_summaries_200_for_authorized_member(self):
        cp = SummaryCheckpointResponse(
            id=1,
            project_id=1,
            checkpoint=datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc),
            summary="Telegram recap",
            is_latest=True,
        )
        with (
            patch.object(ProjectService, "get_project_id", new=AsyncMock(return_value=1)),
            patch.object(ProjectService, "get_project", new=AsyncMock(return_value=SimpleNamespace(id=1))),
            patch.object(
                ProjectService,
                "get_project_members",
                new=AsyncMock(return_value=[{"messaging_account_id": "tg-1"}]),
            ),
            patch.object(SummaryService, "get_checkpoints", new=AsyncMock(return_value=[cp])),
        ):
            res = self.client.get(
                "/api/summaries",
                params={"messaging_account_id": "tg-1", "server_id": "-1001"},
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()), 1)
        self.assertEqual(res.json()[0]["summary"], "Telegram recap")


if __name__ == "__main__":
    unittest.main()
