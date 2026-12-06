import unittest
from unittest.mock import Mock

from app.services.messaging.repository import MessagingRepository
from app.services.database_services import DatabaseServices


class MessagingRepositoryTests(unittest.TestCase):
    def test_get_user_id_uses_backend_connection_factory(self):
        connection = Mock()
        connection.cursor.return_value.fetchone.return_value = (23,)
        database_services = DatabaseServices()
        backend = database_services.messaging(connection_factory=lambda: connection)

        user_id = backend.get_user_id("messaging-user", "server-1")

        self.assertEqual(user_id, 23)
        connection.cursor.return_value.execute.assert_called_once()
        self.assertEqual(
            connection.cursor.return_value.execute.call_args.args[1],
            ("messaging-user", "server-1"),
        )
        connection.close.assert_called_once_with()

    def test_delete_temp_discord_servers_commits_when_rows_are_deleted(self):
        connection = Mock()
        connection.cursor.return_value.rowcount = 1
        database_services = DatabaseServices()
        backend = database_services.messaging(connection_factory=lambda: connection)

        self.assertTrue(backend.delete_temp_discord_servers(user_id=8))

        connection.commit.assert_called_once_with()
        connection.close.assert_called_once_with()

    def test_get_telegram_admins_returns_deduplicated_cached_admins(self):
        connection = Mock()
        connection.cursor.return_value.fetchall.return_value = [
            (2001, "Telegram Admin", "administrator"),
            (2001, "Telegram Admin", "administrator"),
            (2002, "Group Owner", "creator"),
        ]
        backend = MessagingRepository(connection_factory=lambda: connection)

        admins = backend.get_telegram_admins("-100123")

        self.assertEqual(
            admins,
            [
                {
                    "id": "2001",
                    "name": "Telegram Admin",
                    "roles": ["administrator"],
                },
                {"id": "2002", "name": "Group Owner", "roles": ["creator"]},
            ],
        )
        connection.cursor.return_value.execute.assert_called_once()
        self.assertIn(
            "Temp_Telegram_Group",
            connection.cursor.return_value.execute.call_args.args[0],
        )
        self.assertEqual(
            connection.cursor.return_value.execute.call_args.args[1], -100123
        )
        self.assertIn(
            "LOWER([role])",
            connection.cursor.return_value.execute.call_args.args[0],
        )
        connection.close.assert_called_once_with()

    def test_get_telegram_admins_returns_none_when_cache_is_empty(self):
        connection = Mock()
        connection.cursor.return_value.fetchall.return_value = []
        backend = MessagingRepository(connection_factory=lambda: connection)

        self.assertIsNone(backend.get_telegram_admins("-100123"))
        connection.close.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
