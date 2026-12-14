"""Automated System Tests: In-Chat Command Execution (Discord commands + Telegram HTTP APIs + real SQL Server)."""

import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database.database_connection import get_db_connection
from app.discord_bot.commands import summary as discord_summary_cmds
from app.discord_bot.commands import task as discord_task_cmds
from app.routers.summary_router import router as summary_router
from app.routers.task_router import router as task_router


def _fake_interaction(user_id: str, guild_id: str, user_name: str = "tester"):
    interaction = MagicMock()
    interaction.user = SimpleNamespace(id=user_id, name=user_name)
    interaction.guild = SimpleNamespace(id=guild_id)
    interaction.response = MagicMock()
    interaction.response.send_message = AsyncMock()
    return interaction


class InChatCommandSystemTests(unittest.IsolatedAsyncioTestCase):
    """End-to-end tests executing Discord slash callbacks & Telegram backend routes against UniFlowDB."""

    def setUp(self):
        self.conn = get_db_connection()
        if self.conn is None:
            self.skipTest("SQL Server connection unavailable")
        self.conn.autocommit = False
        self.suffix = uuid4().hex[:8]
        self.server_id = f"999000{self.suffix}"
        self.member_chat_id = f"888000{self.suffix}"
        self.outsider_chat_id = f"777000{self.suffix}"

        cur = self.conn.cursor()
        cur.execute(
            "INSERT INTO [User] ([user_name], [password], [fullname]) "
            "OUTPUT INSERTED.[id] VALUES (?, ?, ?)",
            (f"__sys_chat_{self.suffix}", "HashedPass123!", "Chat SysTest User"),
        )
        self.user_id = int(cur.fetchone()[0])

        cur.execute(
            "SET NOCOUNT ON; DECLARE @ids TABLE ([id] INT); "
            "INSERT INTO [Project] ([name], [server_id], [platform]) "
            "OUTPUT INSERTED.[id] INTO @ids VALUES (?, ?, ?); "
            "SELECT [id] FROM @ids;",
            (f"__sys_chat_proj_{self.suffix}", self.server_id, "Discord"),
        )
        self.project_id = int(cur.fetchone()[0])

        cur.execute(
            "INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id]) "
            "VALUES (?, ?, ?, 2)",
            (self.project_id, self.user_id, self.member_chat_id),
        )

        # Seed one task per status (pending-accept, to-do, on-going, in-review, done)
        now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
        due_utc = now_utc + timedelta(days=3)
        self.seeded_statuses = ("pending-accept", "to-do", "on-going", "in-review", "done")
        for st in self.seeded_statuses:
            cur.execute(
                "INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], "
                "[status], [personal], [user_id], [project_id]) "
                "VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
                (
                    f"Task-{st}",
                    f"Desc for {st}",
                    now_utc,
                    due_utc,
                    st,
                    self.user_id,
                    self.project_id,
                ),
            )

        # Seed two summary checkpoints in chronological order
        cur.execute(
            "INSERT INTO [Summary] ([checkpoint], [summary], [project_id]) VALUES (?, ?, ?), (?, ?, ?)",
            (
                now_utc - timedelta(hours=2),
                "Checkpoint 1: Kickoff decisions",
                self.project_id,
                now_utc - timedelta(hours=1),
                "Checkpoint 2: API integration complete",
                self.project_id,
            ),
        )
        self.conn.commit()

        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.include_router(summary_router, prefix="/api")
        self.client = TestClient(app)

    def tearDown(self):
        if getattr(self, "conn", None) is not None:
            try:
                cur = self.conn.cursor()
                cur.execute(
                    "DELETE FROM [Notification_User] WHERE [notification_id] IN "
                    "(SELECT [id] FROM [Notification] WHERE [task_id] IN "
                    "(SELECT [id] FROM [Task] WHERE [project_id] = ?))",
                    (self.project_id,),
                )
                cur.execute(
                    "DELETE FROM [Notification] WHERE [task_id] IN "
                    "(SELECT [id] FROM [Task] WHERE [project_id] = ?)",
                    (self.project_id,),
                )
                cur.execute("DELETE FROM [Summary] WHERE [project_id] = ?", (self.project_id,))
                cur.execute("DELETE FROM [Task] WHERE [project_id] = ?", (self.project_id,))
                cur.execute("DELETE FROM [Project_Member] WHERE [project_id] = ?", (self.project_id,))
                cur.execute("DELETE FROM [Project] WHERE [id] = ?", (self.project_id,))
                cur.execute("DELETE FROM [User] WHERE [id] = ?", (self.user_id,))
                self.conn.commit()
            finally:
                self.conn.close()

    async def test_e2e_discord_task_slash_commands_read_real_sql_tasks(self):
        # /tasks returns all 5 tasks
        inter_all = _fake_interaction(self.member_chat_id, self.server_id)
        await discord_task_cmds.get_tasks.callback(inter_all)
        all_msg = inter_all.response.send_message.await_args.args[0]
        for st in self.seeded_statuses:
            self.assertIn(f"Task-{st}", all_msg)

        # Each status-filtered slash command returns ONLY its matching task
        cmd_map = [
            (discord_task_cmds.get_pending_tasks, "pending-accept"),
            (discord_task_cmds.get_todo_tasks, "to-do"),
            (discord_task_cmds.get_in_progress_tasks, "on-going"),
            (discord_task_cmds.get_in_review_tasks, "in-review"),
            (discord_task_cmds.get_done_tasks, "done"),
        ]
        for cmd, target_status in cmd_map:
            with self.subTest(command=cmd.name):
                inter = _fake_interaction(self.member_chat_id, self.server_id)
                await cmd.callback(inter)
                msg = inter.response.send_message.await_args.args[0]
                self.assertIn(f"Task-{target_status}", msg)
                for other in self.seeded_statuses:
                    if other != target_status:
                        self.assertNotIn(f"Task-{other}", msg)

        # Unlinked Discord user gets friendly rejection message
        inter_outsider = _fake_interaction(self.outsider_chat_id, self.server_id)
        await discord_task_cmds.get_tasks.callback(inter_outsider)
        self.assertEqual(
            inter_outsider.response.send_message.await_args.args[0],
            "You are not associated with any project. Please join a project first.",
        )

    async def test_e2e_discord_summary_slash_commands_read_real_sql_checkpoints(self):
        inter_list = _fake_interaction(self.member_chat_id, self.server_id)
        await discord_summary_cmds.get_all_summaries.callback(inter_list)
        list_msg = inter_list.response.send_message.await_args.args[0]
        self.assertTrue(list_msg.startswith("Summaries:\n1. "))
        self.assertIn("\n2. ", list_msg)

        inter_one = _fake_interaction(self.member_chat_id, self.server_id)
        await discord_summary_cmds.get_summary.callback(inter_one, 1)
        msg_one = inter_one.response.send_message.await_args.args[0]
        self.assertIn("Checkpoint 1: Kickoff decisions", msg_one)

        inter_two = _fake_interaction(self.member_chat_id, self.server_id)
        await discord_summary_cmds.get_summary.callback(inter_two, 2)
        msg_two = inter_two.response.send_message.await_args.args[0]
        self.assertIn("Checkpoint 2: API integration complete", msg_two)

        inter_oob = _fake_interaction(self.member_chat_id, self.server_id)
        await discord_summary_cmds.get_summary.callback(inter_oob, 3)
        self.assertEqual(
            inter_oob.response.send_message.await_args.args[0],
            "Invalid summary number. Please choose a number between 1 and 2.",
        )

    def test_e2e_telegram_backend_endpoints_read_real_sql_and_enforce_membership(self):
        # /api/tasks all & status-filtered
        res_all = self.client.get(
            "/api/tasks",
            params={"messaging_account_id": self.member_chat_id, "server_id": self.server_id},
        )
        self.assertEqual(res_all.status_code, 200)
        for st in self.seeded_statuses:
            self.assertIn(f"Task-{st}", res_all.json())

        res_ongoing = self.client.get(
            "/api/tasks",
            params={
                "messaging_account_id": self.member_chat_id,
                "server_id": self.server_id,
                "status": "on-going",
            },
        )
        self.assertEqual(res_ongoing.status_code, 200)
        self.assertIn("Task-on-going", res_ongoing.json())
        self.assertNotIn("Task-done", res_ongoing.json())

        # /api/summaries authorized member -> 200 with 2 real checkpoints
        res_sum = self.client.get(
            "/api/summaries",
            params={"messaging_account_id": self.member_chat_id, "server_id": self.server_id},
        )
        self.assertEqual(res_sum.status_code, 200)
        body = res_sum.json()
        self.assertEqual(len(body), 2)
        self.assertEqual(body[0]["summary"], "Checkpoint 1: Kickoff decisions")
        self.assertEqual(body[1]["summary"], "Checkpoint 2: API integration complete")

        # /api/summaries unauthorized outsider -> 403
        res_403 = self.client.get(
            "/api/summaries",
            params={"messaging_account_id": self.outsider_chat_id, "server_id": self.server_id},
        )
        self.assertEqual(res_403.status_code, 403)

        # /api/summaries unknown server_id -> 404
        res_404 = self.client.get(
            "/api/summaries",
            params={"messaging_account_id": self.member_chat_id, "server_id": f"missing_{self.suffix}"},
        )
        self.assertEqual(res_404.status_code, 404)


if __name__ == "__main__":
    unittest.main()
