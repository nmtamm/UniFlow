import unittest
import os
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import HTTPException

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


if __name__ == "__main__":
    unittest.main()
