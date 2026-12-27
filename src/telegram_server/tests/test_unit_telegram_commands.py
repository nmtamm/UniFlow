"""Automated Unit Tests: Telegram In-Chat Command Handlers."""

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from app.services import commands as tg_cmds


def _fake_update(chat_id=-100123, chat_type="supergroup", chat_title="CS300", user_id=555):
    update = MagicMock()
    update.effective_chat = SimpleNamespace(id=chat_id, type=chat_type, title=chat_title)
    update.effective_user = SimpleNamespace(id=user_id)
    update.message = MagicMock()
    update.message.reply_text = AsyncMock()
    return update


def _fake_context(args=None):
    return SimpleNamespace(args=args or [])


class TelegramCommandUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_hello_and_get_chat_info(self):
        update = _fake_update(chat_id=-10042, chat_type="group", chat_title="UniFlow Team")
        await tg_cmds.hello(update, _fake_context())
        self.assertIn("Hello!", update.message.reply_text.await_args.args[0])

        update2 = _fake_update(chat_id=-10042, chat_type="group", chat_title="UniFlow Team")
        await tg_cmds.get_chat_info(update2, _fake_context())
        text = update2.message.reply_text.await_args.args[0]
        self.assertIn("Chat ID: -10042", text)
        self.assertIn("Chat Title: UniFlow Team", text)

    async def test_task_commands_success_and_error_fallback(self):
        cases = [
            (tg_cmds.get_tasks, None, "Failed to retrieve tasks."),
            (tg_cmds.get_pending_tasks, "pending-accept", "Failed to retrieve pending tasks."),
            (tg_cmds.get_todo_tasks, "to-do", "Failed to retrieve to-do tasks."),
            (tg_cmds.get_in_progress_tasks, "on-going", "Failed to retrieve in-progress tasks."),
            (tg_cmds.get_in_review_tasks, "in-review", "Failed to retrieve in-review tasks."),
            (tg_cmds.get_done_tasks, "done", "Failed to retrieve done tasks."),
        ]
        for handler, expected_status, err_prefix in cases:
            with self.subTest(handler=handler.__name__, mode="200"):
                update = _fake_update(chat_id=-1001, user_id=77)
                mock_resp = MagicMock(status_code=200)
                mock_resp.json.return_value = "Your tasks:\n1: Demo"
                with patch("app.services.commands.requests.get", return_value=mock_resp) as mock_get:
                    await handler(update, _fake_context())
                params = mock_get.call_args.kwargs["params"]
                self.assertEqual(params["server_id"], "-1001")
                self.assertEqual(params["messaging_account_id"], "77")
                if expected_status is not None:
                    self.assertEqual(params["status"], expected_status)
                update.message.reply_text.assert_awaited_once_with("Your tasks:\n1: Demo")

            with self.subTest(handler=handler.__name__, mode="500"):
                update = _fake_update(chat_id=-1001, user_id=77)
                mock_resp = MagicMock(status_code=500)
                with patch("app.services.commands.requests.get", return_value=mock_resp):
                    await handler(update, _fake_context())
                self.assertTrue(
                    update.message.reply_text.await_args.args[0].startswith(err_prefix)
                )

    async def test_summaries_and_summary_commands_bva(self):
        # Empty summaries
        update = _fake_update()
        resp_empty = MagicMock(status_code=200)
        resp_empty.json.return_value = []
        with patch("app.services.commands.requests.get", return_value=resp_empty):
            await tg_cmds.get_summaries(update, _fake_context())
        update.message.reply_text.assert_awaited_once_with(
            "No summaries available for this project."
        )

        # Populated summaries
        checkpoints = [
            {"id": 1, "checkpoint": "2026-12-10T09:00:00+00:00", "summary": "Summary One"},
            {"id": 2, "checkpoint": "2026-12-11T09:00:00+00:00", "summary": "Summary Two"},
        ]
        update_list = _fake_update()
        resp_full = MagicMock(status_code=200)
        resp_full.json.return_value = checkpoints
        with patch("app.services.commands.requests.get", return_value=resp_full):
            await tg_cmds.get_summaries(update_list, _fake_context())
        text = update_list.message.reply_text.await_args.args[0]
        self.assertTrue(text.startswith("Summaries:\n1. "))
        self.assertIn("\n2. ", text)

        # /summary missing or non-numeric argument
        for bad_args in ([], ["abc"], ["-1"]):
            with self.subTest(args=bad_args):
                u = _fake_update()
                await tg_cmds.get_summary(u, _fake_context(bad_args))
                self.assertIn("Please provide a valid summary number", u.message.reply_text.await_args.args[0])

        # /summary out-of-range BVA: 0 and 3
        for out_arg in (["0"], ["3"]):
            with self.subTest(args=out_arg):
                u = _fake_update()
                with patch("app.services.commands.requests.get", return_value=resp_full):
                    await tg_cmds.get_summary(u, _fake_context(out_arg))
                self.assertIn("between 1 and 2", u.message.reply_text.await_args.args[0])

        # /summary valid: 2
        u_ok = _fake_update()
        with patch("app.services.commands.requests.get", return_value=resp_full):
            await tg_cmds.get_summary(u_ok, _fake_context(["2"]))
        sent = u_ok.message.reply_text.await_args.args[0]
        self.assertTrue(sent.startswith("Summary 2: "))
        self.assertIn("Summary Two", sent)

        # /summaries and /summary API error (500) + /summary empty list + setupCommands
        resp_err = MagicMock(status_code=500)
        for handler, args in (
            (tg_cmds.get_summaries, []),
            (tg_cmds.get_summary, ["1"]),
        ):
            u_err = _fake_update()
            with patch("app.services.commands.requests.get", return_value=resp_err):
                await handler(u_err, _fake_context(args))
            self.assertIn("Failed to retrieve summaries", u_err.message.reply_text.await_args.args[0])

        u_empty = _fake_update()
        with patch("app.services.commands.requests.get", return_value=resp_empty):
            await tg_cmds.get_summary(u_empty, _fake_context(["1"]))
        u_empty.message.reply_text.assert_awaited_once_with(
            "No summaries available for this project."
        )

        # /tasks with status arg branch
        u_tasks = _fake_update()
        resp_ok = MagicMock(status_code=200)
        resp_ok.json.return_value = "Your tasks"
        with patch("app.services.commands.requests.get", return_value=resp_ok):
            await tg_cmds.get_tasks(u_tasks, _fake_context(["to-do"]))
        u_tasks.message.reply_text.assert_awaited_once_with("Your tasks")

        # setupCommands registers bot commands
        fake_app = MagicMock()
        fake_app.bot.set_my_commands = AsyncMock()
        await tg_cmds.setupCommands(fake_app)
        fake_app.bot.set_my_commands.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
