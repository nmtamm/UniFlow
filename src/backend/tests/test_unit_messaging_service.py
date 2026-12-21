import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.routers.discord_router import router as discord_router
from app.routers.telegram_router import router as telegram_router
from app.services.messaging.repository import MessagingRepository
from app.services.messaging.service import MessagingService


class MessagingServiceTests(unittest.IsolatedAsyncioTestCase):
    def test_service_owns_repository_by_default(self):
        service = MessagingService()

        self.assertIsInstance(service.backend, MessagingRepository)

    async def test_discord_callback_uses_service_method_and_injected_backend(self):
        backend = Mock()
        service = MessagingService(backend=backend)
        servers = [{"id": "guild-1", "name": "Project"}]
        request = SimpleNamespace(
            query_params={"code": "oauth-code", "state": "12"}
        )

        with patch.object(service, "get_discord_servers", return_value=servers):
            response = await service.discord_callback(request)

        self.assertEqual(response.status_code, 200)
        backend.add_temp_discord_servers.assert_called_once_with(servers, "12")

    def test_telegram_admin_lookup_calls_bot_api_and_excludes_bots(self):
        response = Mock()
        response.json.return_value = {
            "ok": True,
            "result": [
                {
                    "status": "creator",
                    "user": {
                        "id": 2001,
                        "is_bot": False,
                        "first_name": "Group",
                        "last_name": "Owner",
                    },
                },
                {
                    "status": "administrator",
                    "user": {
                        "id": 2002,
                        "is_bot": False,
                        "first_name": "Admin",
                        "username": "admin",
                    },
                },
                {
                    "status": "administrator",
                    "user": {"id": 9999, "is_bot": True, "first_name": "UniFlow"},
                },
            ],
        }
        service = MessagingService(backend=Mock())
        with patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "test-token"}):
            with patch(
                "app.services.messaging.service.requests.get", return_value=response
            ) as get:
                admins = service.get_telegram_admins("-100123")

        self.assertEqual(
            admins,
            [
                {
                    "id": "2001",
                    "name": "Group Owner",
                    "roles": ["creator"],
                },
                {"id": "2002", "name": "Admin", "roles": ["administrator"]},
            ],
        )
        get.assert_called_once_with(
            "https://api.telegram.org/bottest-token/getChatAdministrators",
            params={"chat_id": "-100123"},
            timeout=10,
        )
        response.raise_for_status.assert_called_once_with()

    def test_telegram_admin_lookup_reports_missing_bot_token(self):
        service = MessagingService(backend=Mock())
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(HTTPException) as raised:
                service.get_telegram_admins("-100123")

        self.assertEqual(raised.exception.status_code, 503)

    def test_telegram_admin_lookup_reports_api_failure(self):
        response = Mock()
        response.json.return_value = {"ok": False}
        service = MessagingService(backend=Mock())
        with patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "test-token"}):
            with patch(
                "app.services.messaging.service.requests.get", return_value=response
            ):
                with self.assertRaises(HTTPException) as raised:
                    service.get_telegram_admins("-100123")

        self.assertEqual(raised.exception.status_code, 502)

    def test_discord_oauth_urls_and_addbot_callback(self):
        service = MessagingService(backend=Mock())
        login_res = service.discord_login("42")
        self.assertIn("state=42", login_res["url"])

        bot_res = service.add_bot_to_server("srv-1")
        self.assertIn("guild_id=srv-1", bot_res["url"])

        cb_res = service.addbot_callback(SimpleNamespace(query_params={"guild_id": "srv-1"}))
        self.assertEqual(cb_res.status_code, 200)
        self.assertIn("srv-1", cb_res.body.decode())

        tg_bot = service.add_bot()
        self.assertIn("url", tg_bot)

    async def test_discord_callback_missing_code_and_error(self):
        service = MessagingService(backend=Mock())
        no_code = await service.discord_callback(SimpleNamespace(query_params={}))
        self.assertIn("Authorization failed", no_code.body.decode())

        with patch.object(service, "get_discord_servers", side_effect=RuntimeError("oauth err")):
            with self.assertRaises(HTTPException) as exc:
                await service.discord_callback(SimpleNamespace(query_params={"code": "c", "state": "1"}))
            self.assertEqual(exc.exception.status_code, 400)

    def test_get_discord_servers_success_and_failures(self):
        service = MessagingService(backend=Mock())

        bad_tok = Mock(status_code=400, text="bad")
        with patch("app.services.messaging.service.requests.post", return_value=bad_tok):
            with self.assertRaises(Exception):
                service.get_discord_servers("code")

        ok_tok = Mock(status_code=200)
        ok_tok.json.return_value = {"access_token": "tok"}
        bad_guilds = Mock(status_code=500, text="err")
        with (
            patch("app.services.messaging.service.requests.post", return_value=ok_tok),
            patch("app.services.messaging.service.requests.get", return_value=bad_guilds),
        ):
            with self.assertRaises(Exception):
                service.get_discord_servers("code")

        ok_guilds = Mock(status_code=200)
        ok_guilds.json.return_value = [
            {"id": "1", "name": "Owner", "owner": True, "permissions": "0"},
            {"id": "2", "name": "Manager", "owner": False, "permissions": str(0x20)},
            {"id": "3", "name": "Viewer", "owner": False, "permissions": "0"},
        ]
        with (
            patch("app.services.messaging.service.requests.post", return_value=ok_tok),
            patch("app.services.messaging.service.requests.get", return_value=ok_guilds),
        ):
            guilds = service.get_discord_servers("code")
        self.assertEqual(guilds, [{"id": "1", "name": "Owner"}, {"id": "2", "name": "Manager"}])

    async def test_discord_members_and_simple_backend_delegations(self):
        backend = Mock()
        backend.get_temp_discord_servers.return_value = [{"id": "1", "name": "G"}]
        backend.get_telegram_chat.return_value = {"chat_id": 1}
        backend.delete_temp_discord_servers.return_value = True
        backend.delete_temp_telegram_groups.return_value = True
        service = MessagingService(backend=backend)

        self.assertEqual(await service.return_servers(1), [{"id": "1", "name": "G"}])
        backend.get_temp_discord_servers.side_effect = FileNotFoundError()
        self.assertEqual(await service.return_servers(1), [])

        self.assertEqual(await service.get_telegram_chat("tok"), {"chat_id": 1})
        self.assertTrue(await service.delete_temp_discord_servers(1))
        self.assertTrue(await service.delete_temp_telegram_groups("1"))

        discord_client = Mock()
        discord_client.is_ready.return_value = False
        with patch("app.services.messaging.service.client", discord_client):
            with self.assertRaises(HTTPException) as exc:
                await service.get_members("123")
            self.assertEqual(exc.exception.status_code, 400)

        discord_client.is_ready.return_value = True
        discord_client.get_guild.return_value = None
        with patch("app.services.messaging.service.client", discord_client):
            with self.assertRaises(HTTPException) as exc2:
                await service.get_members("123")
            self.assertEqual(exc2.exception.status_code, 400)

        async def fake_fetch_members(limit=None):
            yield SimpleNamespace(id=1, name="Bot", bot=True, roles=[])
            yield SimpleNamespace(
                id=2,
                name="Alice",
                bot=False,
                roles=[SimpleNamespace(name="@everyone"), SimpleNamespace(name="Dev")],
            )

        guild = Mock()
        guild.fetch_members = fake_fetch_members
        discord_client.get_guild.return_value = guild
        with patch("app.services.messaging.service.client", discord_client):
            members = await service.get_members("123")
        self.assertEqual(members, [{"id": "2", "name": "Alice", "roles": ["Dev"]}])

    async def test_discord_and_telegram_ai_messages_and_notify(self):
        backend = Mock()
        backend.get_telegram_ai_messages.return_value = [{"id": 1, "content": "hi"}]
        backend.get_telegram_attachment.return_value = ["att1"]
        service = MessagingService(backend=backend)
        service.database_services = Mock()
        service.external_services = Mock()

        msgs = service.get_telegram_ai_messages("100", None, None, 10, with_attachments=True)
        self.assertEqual(msgs[0]["attachments"], ["att1"])

        backend.get_telegram_attachment.return_value = None
        with self.assertRaises(RuntimeError):
            service.get_telegram_ai_messages("100", None, None, 10, with_attachments=True)

        # get_telegram_messages
        backend.get_telegram_message.return_value = None
        with self.assertRaises(HTTPException) as exc:
            await service.get_telegram_messages(100)
        self.assertEqual(exc.exception.status_code, 404)

        backend.get_telegram_message.return_value = [
            {"id": 1, "content": "old", "timestamp": "2026-01-01T00:00:00"},
            {"id": 2, "content": "new", "timestamp": "2026-12-01T00:00:00"},
        ]
        backend.get_telegram_attachment.side_effect = [["key1"], []]
        service.external_services.backblaze.get_backblaze_url.return_value = "https://cdn/key1"
        tg_msgs = await service.get_telegram_messages(100, latestTimestamp="2026-06-01T00:00:00")
        self.assertEqual(len(tg_msgs), 1)
        self.assertEqual(tg_msgs[0]["attachments"], ["https://cdn/key1"])

        # notify_task_assigned Discord & Telegram
        with patch("app.services.messaging.service.send_discord_message", new=AsyncMock()) as send_dc:
            await service.notify_task_assigned("s1", "m1", "u1", "hi", 1, 2, "Discord", "p1")
            send_dc.assert_awaited_once()

        tg_ok = Mock(status_code=200, text="ok")
        tg_ok.json.return_value = {"private_channel_id": "pc-9"}
        with patch("app.services.messaging.service.requests.post", return_value=tg_ok):
            await service.notify_task_assigned("s1", "m1", "u1", "hi", 1, 2, "Telegram", None)
        service.database_services.update_private_channel_id.assert_called_once()

        tg_err = Mock(status_code=500, text="fail")
        with patch("app.services.messaging.service.requests.post", return_value=tg_err):
            await service.notify_task_assigned("s1", "m1", "u1", "hi", 1, 2, "Telegram", None)

    async def test_get_discord_ai_messages(self):
        service = MessagingService(backend=Mock())
        service.database_services = Mock()
        service.external_services = Mock()
        service.external_services.backblaze.upload_stream_to_backblaze.return_value = "bb-key"

        discord_client = Mock()
        discord_client.is_ready.return_value = True

        att = Mock()
        att.read = AsyncMock(return_value=b"bytes")
        att.filename = "f.txt"
        att.content_type = "text/plain"

        msg = SimpleNamespace(
            id=10,
            author=SimpleNamespace(id=55),
            created_at=datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc),
            content="task update",
            attachments=[att],
        )

        async def history(limit=None, after=None, oldest_first=True):
            yield msg

        ch_public = Mock(id=101)
        ch_public.permissions_for.return_value = SimpleNamespace(view_channel=True, read_message_history=True)
        ch_public.history = history
        ch_private = Mock(id=999)

        guild = Mock(me=Mock(), text_channels=[ch_private, ch_public])
        discord_client.get_guild.return_value = guild
        service.database_services.projects.get_private_channel_ids.return_value = ["999"]

        with patch("app.services.messaging.service.client", discord_client):
            res = await service.get_discord_ai_messages(
                project_id=1, server_id="123", cursor_time=None, cursor_id=None, limit=5, with_attachments=True
            )
        self.assertEqual(len(res), 1)
        self.assertEqual(res[0]["attachments"], ["bb-key"])


class MessagingRouterTests(unittest.TestCase):
    def test_telegram_and_discord_routers(self):
        app = FastAPI()
        app.include_router(telegram_router, prefix="/api")
        app.include_router(discord_router, prefix="/api")

        svc = Mock()
        svc.add_bot.return_value = {"url": "https://t.me/bot"}
        svc.get_telegram_chat = AsyncMock(return_value=None)
        svc.get_telegram_messages = AsyncMock(return_value=[{"id": 1}])
        svc.delete_temp_telegram_groups = AsyncMock(return_value=True)
        svc.discord_login.return_value = {"url": "https://discord.com/oauth"}
        svc.discord_callback = AsyncMock(return_value={"ok": True})
        svc.add_bot_to_server.return_value = {"url": "https://discord.com/bot"}
        svc.return_servers = AsyncMock(return_value=[{"id": "1"}])
        svc.get_members = AsyncMock(return_value=[{"id": "2"}])
        svc.addbot_callback.return_value = {"ok": True}
        svc.delete_temp_discord_servers = AsyncMock(return_value=True)

        with (
            patch("app.routers.telegram_router.MessagingService", return_value=svc),
            patch("app.routers.discord_router.MessagingService", return_value=svc),
        ):
            with TestClient(app) as client:
                self.assertEqual(client.post("/api/telegram/add-bot").status_code, 200)
                self.assertEqual(client.get("/api/telegram/members", params={"payload": "p"}).status_code, 200)
                svc.get_telegram_chat = AsyncMock(return_value={"chat_id": 1})
                self.assertTrue(client.get("/api/telegram/members", params={"payload": "p"}).json()["success"])
                self.assertEqual(client.get("/api/telegram/messages", params={"chat_id": "123"}).status_code, 200)
                self.assertEqual(client.delete("/api/telegram/messages", params={"chat_id": "123"}).status_code, 200)

                svc.delete_temp_telegram_groups = AsyncMock(return_value=False)
                self.assertEqual(client.delete("/api/telegram/messages", params={"chat_id": "123"}).status_code, 500)

                self.assertEqual(client.post("/api/discord/login", json={"user_id": 1}).status_code, 200)
                self.assertEqual(client.get("/api/discord/login/callback").status_code, 200)
                self.assertEqual(client.post("/api/discord/servers/1").status_code, 200)
                self.assertEqual(client.get("/api/discord/servers", params={"user_id": 1}).status_code, 200)
                self.assertEqual(client.get("/api/discord/servers/1/members").status_code, 200)
                self.assertEqual(client.get("/api/discord/bot/callback").status_code, 200)
                self.assertEqual(client.delete("/api/discord/servers", params={"user_id": 1}).status_code, 200)

                svc.delete_temp_discord_servers = AsyncMock(return_value=False)
                self.assertEqual(client.delete("/api/discord/servers", params={"user_id": 1}).status_code, 500)


if __name__ == "__main__":
    unittest.main()
