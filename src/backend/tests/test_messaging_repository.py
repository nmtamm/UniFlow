import unittest
from unittest.mock import Mock

from app.services.messaging.repository import MessagingRepository
from app.services.database_services import DatabaseServices


class MessagingRepositoryTests(unittest.TestCase):
    def test_delete_temp_discord_servers_commits_when_rows_are_deleted(self):
        connection = Mock()
        connection.cursor.return_value.rowcount = 1
        database_services = DatabaseServices(connection_factory=lambda: connection)
        backend = database_services.messaging

        self.assertTrue(backend.delete_temp_discord_servers(user_id=8))

        connection.commit.assert_called_once_with()
        connection.close.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
