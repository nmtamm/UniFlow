import unittest
from unittest.mock import Mock

from app.services.notifications.repository import NotificationRepository
from app.services.notifications.service import NotificationService


class NotificationRepositoryTests(unittest.TestCase):
    def test_mark_all_notifications_read_updates_project_rows_and_commits(self):
        connection = Mock()
        connection.cursor.return_value.rowcount = 1
        backend = NotificationRepository(connection_factory=lambda: connection)

        self.assertTrue(backend.mark_all_notifications_read(user_id=7, project_id=12))

        cursor = connection.cursor.return_value
        query, *parameters = cursor.execute.call_args.args
        self.assertIn("UPDATE [Notification_User]", query)
        self.assertIn("SELECT [id] FROM [Notification] WHERE [project_id] = ?", query)
        self.assertEqual(parameters, ["read", 7, 12])
        connection.commit.assert_called_once_with()
        connection.close.assert_called_once_with()

    def test_notification_service_owns_repository_by_default(self):
        service = NotificationService()

        self.assertIsInstance(service.backend, NotificationRepository)


if __name__ == "__main__":
    unittest.main()
