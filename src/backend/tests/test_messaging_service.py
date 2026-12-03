import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from app.services.messaging.repository import MessagingRepository
from app.services.messaging.service import MessagingService


class MessagingServiceTests(unittest.TestCase):
    def test_service_owns_repository_by_default(self):
        service = MessagingService(storage_backend=Mock())

        self.assertIsInstance(service.backend, MessagingRepository)

    def test_discord_callback_uses_service_method_and_injected_backend(self):
        backend = Mock()
        service = MessagingService(backend=backend)
        servers = [{"id": "guild-1", "name": "Project"}]
        request = SimpleNamespace(
            query_params={"code": "oauth-code", "state": "12"}
        )

        with patch.object(service, "get_discord_servers", return_value=servers):
            response = service.discord_callback(request)

        self.assertEqual(response.status_code, 200)
        backend.add_temp_discord_servers.assert_called_once_with(servers, "12")


if __name__ == "__main__":
    unittest.main()
