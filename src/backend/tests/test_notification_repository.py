import sqlite3
import unittest
from datetime import datetime
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.notification_router import router
from app.services.notifications.repository import NotificationRepository
from app.services.notifications.service import NotificationService
from app.utils.auth_token import create_access_token


class NotificationRepositoryTests(unittest.TestCase):
    def test_notification_timestamps_are_serialized_as_utc(self):
        connection = Mock()
        connection.cursor.return_value.fetchall.return_value = [
            (
                10,
                "Assigned a task",
                datetime(2026, 11, 20, 9, 0),
                1,
                2,
                "assigned",
                "unread",
                "Build project board",
                datetime(2026, 11, 22, 16, 59),
                "pending-accept",
                None,
                None,
            )
        ]
        repository = NotificationRepository(connection_factory=lambda: connection)

        notification = repository.get_notifications(
            user_id=7, projects=[{"id": 1, "manager_id": 8}]
        )[0]

        self.assertEqual(notification.created_at, "2026-11-20T09:00:00Z")
        self.assertEqual(notification.due_date, "2026-11-22T16:59:00+00:00")

    def test_mark_notification_read_scopes_update_and_supports_retries(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE Notification (id INTEGER PRIMARY KEY, project_id INTEGER);
            CREATE TABLE Notification_User (
                notification_id INTEGER, user_id INTEGER, status TEXT,
                PRIMARY KEY (notification_id, user_id)
            );
            INSERT INTO Notification VALUES (10, 1), (11, 1), (12, 2), (13, 1);
            INSERT INTO Notification_User VALUES
                (10, 7, 'unread'), (11, 7, 'unread'), (12, 7, 'unread'),
                (10, 8, 'unread'), (13, 8, 'unread');
        """)

        connection = Mock()
        cursor = connection.cursor.return_value

        def execute(query, *parameters):
            cursor.rowcount = db.execute(query, parameters).rowcount

        cursor.execute.side_effect = execute
        connection.commit.side_effect = db.commit
        repository = NotificationRepository(connection_factory=lambda: connection)

        self.assertFalse(repository.mark_notification_read(7, 2, 10))
        self.assertFalse(repository.mark_notification_read(7, 1, 13))
        self.assertTrue(repository.mark_notification_read(7, 1, 10))
        self.assertTrue(repository.mark_notification_read(7, 1, 10))
        self.assertEqual(
            db.execute(
                "SELECT * FROM Notification_User ORDER BY user_id, notification_id"
            ).fetchall(),
            [
                (10, 7, "read"),
                (11, 7, "unread"),
                (12, 7, "unread"),
                (10, 8, "unread"),
                (13, 8, "unread"),
            ],
        )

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


class NotificationRouteTests(unittest.TestCase):
    def test_mark_notification_read_authenticates_recipient_and_returns_not_found(self):
        app = FastAPI()
        app.include_router(router, prefix="/api")
        backend = Mock(spec=NotificationRepository)
        service = NotificationService(backend=backend)
        path = "/api/7/projects/1/notifications/10/mark-read"
        recipient = {"Authorization": f"Bearer {create_access_token(7)}"}
        other_user = {"Authorization": f"Bearer {create_access_token(8)}"}

        # The router constructs NotificationService inline; patch that construction site.
        with patch(
            "app.routers.notification_router.NotificationService",
            return_value=service,
        ):
            with TestClient(app) as client:
                self.assertEqual(client.post(path).status_code, 401)
                self.assertEqual(client.post(path, headers=other_user).status_code, 403)
                backend.mark_notification_read.assert_not_called()

                backend.mark_notification_read.return_value = False
                self.assertEqual(client.post(path, headers=recipient).status_code, 404)

                backend.mark_notification_read.return_value = True
                response = client.post(path, headers=recipient)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"success": True})
                backend.mark_notification_read.assert_called_with(7, 1, 10)


if __name__ == "__main__":
    unittest.main()
