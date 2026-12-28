"""Unit tests for src/telegram_server/app/main.py and supporting server modules."""

import importlib
import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from botocore.exceptions import ClientError
from fastapi import FastAPI
from fastapi.testclient import TestClient
from telegram.error import BadRequest


class TelegramMainTests(unittest.IsolatedAsyncioTestCase):
    def test_module_imports_and_registers_handlers_and_api(self):
        fake_bot = MagicMock()
        fake_updater = MagicMock()
        fake_app = MagicMock()
        fake_app.bot = fake_bot
        fake_app.updater = fake_updater

        fake_builder = MagicMock()
        fake_builder.token.return_value = fake_builder
        fake_builder.connect_timeout.return_value = fake_builder
        fake_builder.read_timeout.return_value = fake_builder
        fake_builder.write_timeout.return_value = fake_builder
        fake_builder.build.return_value = fake_app

        with (
            patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "123456:TEST_TOKEN"}),
            patch("telegram.ext.ApplicationBuilder", return_value=fake_builder),
        ):
            import app.main as tg_main

            importlib.reload(tg_main)

            self.assertEqual(tg_main.api.title, "UniFlow Telegram Service")
            self.assertIs(tg_main.api.state.bot, fake_bot)
            # 1 ChatMemberHandler + 10 CommandHandlers + 1 MessageHandler = 12
            self.assertEqual(fake_app.add_handler.call_count, 12)
            msg = tg_main.TelegramMessage(chat_id=123, text="hi")
            self.assertEqual(msg.chat_id, 123)
            self.assertIsNone(msg.message_thread_id)

    async def test_main_starts_and_shuts_down_cleanly(self):
        fake_updater = MagicMock()
        fake_updater.start_polling = AsyncMock()
        fake_updater.stop = AsyncMock()

        fake_app = MagicMock()
        fake_app.bot = MagicMock()
        fake_app.updater = fake_updater
        fake_app.initialize = AsyncMock()
        fake_app.start = AsyncMock()
        fake_app.stop = AsyncMock()
        fake_app.shutdown = AsyncMock()

        fake_builder = MagicMock()
        fake_builder.token.return_value = fake_builder
        fake_builder.connect_timeout.return_value = fake_builder
        fake_builder.read_timeout.return_value = fake_builder
        fake_builder.write_timeout.return_value = fake_builder
        fake_builder.build.return_value = fake_app

        fake_server = MagicMock()
        fake_server.serve = AsyncMock()

        with (
            patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "123456:TEST_TOKEN"}),
            patch("telegram.ext.ApplicationBuilder", return_value=fake_builder),
        ):
            import app.main as tg_main

            importlib.reload(tg_main)

            with (
                patch.object(tg_main, "setupCommands", new=AsyncMock()) as mock_setup,
                patch.object(tg_main.uvicorn, "Config", return_value=MagicMock()) as mock_cfg,
                patch.object(tg_main.uvicorn, "Server", return_value=fake_server),
            ):
                await tg_main.main()

            fake_app.initialize.assert_awaited_once()
            mock_setup.assert_awaited_once_with(fake_app)
            fake_app.start.assert_awaited_once()
            fake_updater.start_polling.assert_awaited_once()
            mock_cfg.assert_called_once_with(
                tg_main.api, host="0.0.0.0", port=9000, log_level="info"
            )
            fake_server.serve.assert_awaited_once()
            fake_updater.stop.assert_awaited_once()
            fake_app.stop.assert_awaited_once()
            fake_app.shutdown.assert_awaited_once()


class TelegramServerModulesTests(unittest.IsolatedAsyncioTestCase):
    def test_messages_router_stream_endpoints(self):
        from app.routers import messages_router

        app = FastAPI()
        app.include_router(messages_router.router, prefix="/api")

        bot = MagicMock()
        bot.send_message = AsyncMock()
        app.state.bot = bot

        with TestClient(app) as client:
            # Existing thread_id
            r1 = client.post(
                "/api/stream",
                json={
                    "server_id": "-1001",
                    "username": "alice",
                    "private_channel_id": "42",
                    "message": "hello",
                },
            )
            self.assertEqual(r1.status_code, 200)
            self.assertEqual(r1.json(), {"private_channel_id": None})

            # Non-forum chat -> 400
            bot.get_chat = AsyncMock(return_value=SimpleNamespace(is_forum=False))
            r2 = client.post(
                "/api/stream",
                json={"server_id": "-1001", "username": "alice", "message": "hi"},
            )
            self.assertEqual(r2.status_code, 400)

            # Forum chat + BadRequest -> 400
            bot.get_chat = AsyncMock(return_value=SimpleNamespace(is_forum=True))
            bot.create_forum_topic = AsyncMock(side_effect=BadRequest("topic err"))
            r3 = client.post(
                "/api/stream",
                json={"server_id": "-1001", "username": "alice", "message": "hi"},
            )
            self.assertEqual(r3.status_code, 400)

            # Forum chat + create topic success -> 200 with private_channel_id
            bot.create_forum_topic = AsyncMock(
                return_value=SimpleNamespace(message_thread_id=777)
            )
            r4 = client.post(
                "/api/stream",
                json={"server_id": "-1001", "username": "alice", "message": "hi"},
            )
            self.assertEqual(r4.status_code, 200)
            self.assertEqual(r4.json(), {"private_channel_id": "777"})

    async def test_auth_services_track_bot_added(self):
        from app.services import auth_services

        update_none = SimpleNamespace(my_chat_member=None)
        await auth_services.track_bot_added(update_none, MagicMock())

        admin_human = SimpleNamespace(
            user=SimpleNamespace(id=1, full_name="Alice", is_bot=False),
            status="creator",
        )
        admin_bot = SimpleNamespace(
            user=SimpleNamespace(id=2, full_name="Bot", is_bot=True),
            status="administrator",
        )
        ctx = MagicMock()
        ctx.bot.get_chat_administrators = AsyncMock(return_value=[admin_human, admin_bot])
        update = SimpleNamespace(
            my_chat_member=SimpleNamespace(
                chat=SimpleNamespace(id=-1001, title="Team"),
                old_chat_member=SimpleNamespace(status="left"),
                new_chat_member=SimpleNamespace(status="administrator"),
                from_user=SimpleNamespace(id=1),
            )
        )
        with patch("app.services.auth_services.replace_cached_telegram_admins") as rep:
            await auth_services.track_bot_added(update, ctx)
            rep.assert_called_once_with(
                -1001, "Team", [{"user_id": 1, "user_name": "Alice", "role": "creator"}]
            )

        ctx.bot.get_chat_administrators = AsyncMock(side_effect=RuntimeError("tg err"))
        await auth_services.track_bot_added(update, ctx)

    async def test_message_services_and_backblaze_and_database_services(self):
        from app.services import backblaze_services, database_services, message_services

        # backblaze_upload
        with (
            patch.object(backblaze_services.s3_client, "upload_file") as up,
            patch("app.services.backblaze_services.os.remove") as rm,
        ):
            self.assertEqual(backblaze_services.backblaze_upload("dir/a.jpg"), "a.jpg")
            up.assert_called_once()
            rm.assert_called_once_with("dir/a.jpg")

        with patch.object(
            backblaze_services.s3_client,
            "upload_file",
            side_effect=ClientError({"Error": {"Code": "500"}}, "PutObject"),
        ):
            self.assertIsNone(backblaze_services.backblaze_upload("dir/a.jpg"))

        # database_services
        conn = MagicMock()
        cursor = conn.cursor.return_value
        with patch("app.services.database_services.get_db_connection", return_value=conn):
            # The duplicate lookup now selects a single matching row.
            cursor.execute.return_value.fetchone.return_value = (1,)
            duplicate = database_services.save_message(10, 1, 2, "hi", "t")
            self.assertFalse(duplicate["success"])
            self.assertIn("already exists", duplicate["message"])
            cursor.execute.assert_called_once_with(
                "SELECT 1 FROM Telegram_Message WHERE message_id = ?", (10,)
            )
            conn.commit.assert_not_called()
            conn.close.assert_called_once()

            conn.reset_mock()
            cursor.execute.return_value.fetchone.return_value = None
            self.assertEqual(
                database_services.save_message(11, 1, 2, "hi", "t"),
                {"success": True, "message": "Message saved successfully."},
            )
            self.assertEqual(cursor.execute.call_count, 2)
            cursor.execute.assert_any_call(
                "SELECT 1 FROM Telegram_Message WHERE message_id = ?", (11,)
            )
            cursor.execute.assert_any_call(
                "INSERT INTO Telegram_Message (message_id, chat_id, sender_id, content, timestamp) VALUES (?, ?, ?, ?, ?)",
                (11, 1, 2, "hi", "t"),
            )
            conn.commit.assert_called_once()
            conn.rollback.assert_not_called()
            conn.close.assert_called_once()

            conn.reset_mock()
            database_services.replace_cached_telegram_admins(
                1, "Team", [{"user_id": 2, "user_name": "Alice", "role": "creator"}]
            )
            conn.commit.assert_called_once()

            conn.reset_mock()
            cursor.execute.return_value.fetchone.return_value = None
            self.assertFalse(database_services.save_attachment(11, "url")["success"])
            conn.commit.assert_not_called()
            conn.close.assert_called_once()

            conn.reset_mock()
            cursor.execute.return_value.fetchone.return_value = (99,)
            self.assertTrue(database_services.save_attachment(11, "url")["success"])
            cursor.execute.assert_any_call(
                "INSERT INTO Temp_Telegram_Resource (message_id, url) VALUES (?, ?)",
                (99, "url"),
            )
            conn.commit.assert_called_once()
            conn.rollback.assert_not_called()
            conn.close.assert_called_once()

        with patch("app.services.database_services.get_db_connection", return_value=None):
            with self.assertRaises(RuntimeError):
                database_services.replace_cached_telegram_admins(1, "Team", [])

        # message_services: migration + normal message + attachment + create_topic
        await message_services.handle_group_message(
            SimpleNamespace(effective_message=None, effective_chat=None), MagicMock()
        )
        mig_update = SimpleNamespace(
            effective_message=SimpleNamespace(migrate_to_chat_id=-100999),
            effective_chat=SimpleNamespace(id=-1001, title="Team"),
        )
        with patch(
            "app.services.message_services.requests.post",
            return_value=SimpleNamespace(status_code=500, text="err"),
        ):
            await message_services.handle_group_message(mig_update, MagicMock())

        photo = SimpleNamespace(file_id="f1", file_unique_id="u1")
        msg_update = SimpleNamespace(
            effective_message=SimpleNamespace(
                migrate_to_chat_id=None,
                photo=[photo],
                document=None,
                video=None,
                audio=None,
                message_id=5,
                from_user=SimpleNamespace(id=7),
                text="hello",
                caption=None,
                date=datetime(2026, 12, 1, tzinfo=timezone.utc),
            ),
            effective_chat=SimpleNamespace(id=-1001, title="Team"),
        )
        tg_file = MagicMock()
        tg_file.download_to_drive = AsyncMock()
        ctx = MagicMock()
        ctx.bot.get_file = AsyncMock(return_value=tg_file)
        with (
            patch("app.services.message_services.save_message") as sm,
            patch("app.services.message_services.backblaze_upload", return_value="bb.jpg"),
            patch("app.services.message_services.save_attachment") as sa,
        ):
            await message_services.handle_group_message(msg_update, ctx)
            sm.assert_called_once()
            sa.assert_called_once_with(5, "bb.jpg")

        fake_bot = MagicMock()
        fake_bot.create_forum_topic = AsyncMock(
            return_value=SimpleNamespace(message_thread_id=888)
        )
        self.assertEqual(await message_services.create_topic(fake_bot, -1001, "t"), 888)

    async def test_additional_message_and_database_branches(self):
        import requests
        from app.services import database_services, message_services

        # migration RequestException branch
        mig_update = SimpleNamespace(
            effective_message=SimpleNamespace(migrate_to_chat_id=-100999),
            effective_chat=SimpleNamespace(id=-1001, title="Team"),
        )
        with patch(
            "app.services.message_services.requests.post",
            side_effect=requests.RequestException("network down"),
        ):
            await message_services.handle_group_message(mig_update, MagicMock())

        # document, video, and audio attachments
        tg_file = MagicMock()
        tg_file.download_to_drive = AsyncMock()
        ctx = MagicMock()
        ctx.bot.get_file = AsyncMock(return_value=tg_file)
        for field in ("document", "video", "audio"):
            att = SimpleNamespace(file_id=f"f_{field}", file_unique_id=f"u_{field}")
            msg_kwargs = {
                "migrate_to_chat_id": None,
                "photo": [],
                "document": att if field == "document" else None,
                "video": att if field == "video" else None,
                "audio": att if field == "audio" else None,
                "message_id": 6,
                "from_user": None,
                "text": None,
                "caption": f"{field} cap",
                "date": datetime(2026, 12, 1, tzinfo=timezone.utc),
            }
            update = SimpleNamespace(
                effective_message=SimpleNamespace(**msg_kwargs),
                effective_chat=SimpleNamespace(id=-1001, title="Team"),
            )
            with (
                patch("app.services.message_services.save_message"),
                patch("app.services.message_services.backblaze_upload", return_value=f"bb_{field}"),
                patch("app.services.message_services.save_attachment"),
            ):
                await message_services.handle_group_message(update, ctx)

        # database_services error paths (conn is None, query exceptions, rollback)
        with patch("app.services.database_services.get_db_connection", return_value=None):
            unavailable = {"success": False, "message": "Database is unavailable."}
            self.assertEqual(database_services.save_message(1, 1, 2, "x", "t"), unavailable)
            self.assertEqual(database_services.save_attachment(1, "u"), unavailable)

        bad_conn = MagicMock()
        bad_conn.cursor.return_value.execute.side_effect = RuntimeError("sql boom")
        with patch("app.services.database_services.get_db_connection", return_value=bad_conn):
            failure = {"success": False, "message": "sql boom"}
            self.assertEqual(database_services.save_message(1, 1, 2, "x", "t"), failure)
            self.assertEqual(database_services.save_attachment(1, "u"), failure)
            with self.assertRaisesRegex(RuntimeError, "sql boom"):
                database_services.replace_cached_telegram_admins(1, "Team", [])
            self.assertEqual(bad_conn.rollback.call_count, 3)
            self.assertEqual(bad_conn.close.call_count, 3)
            bad_conn.commit.assert_not_called()


if __name__ == "__main__":
    unittest.main()
