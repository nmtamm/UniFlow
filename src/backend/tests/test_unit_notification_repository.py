import asyncio
import json
import sqlite3
import threading
import unittest
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.notification_router import event_stream, router
from app.schemas.project import AutoServiceStatus
from app.services.notifications import dispatcher, listener
from app.services.notifications.repository import NotificationRepository
from app.services.notifications.service import NotificationService
from app.services.notifications.sse_manager import NotificationSSEManager
from app.utils.auth_token import create_access_token


class NotificationRepositoryTests(unittest.TestCase):
    def test_invitation_is_visible_without_any_memberships(self):
        connection = Mock()
        connection.cursor.return_value.fetchall.return_value = [
            (42, "Alex invited you to join Alpha.", datetime(2026, 11, 20), 3, None,
             "project_invitation", "unread", None, None, None, None, None, "pending", 5)
        ]
        repository = NotificationRepository(connection_factory=lambda: connection)
        invitation = repository.get_notifications(7, [])[0]
        self.assertEqual(invitation.kind, "project_invitation")
        self.assertEqual(invitation.invitation_status, "pending")
        self.assertEqual(invitation.actor_id, 5)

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

    def test_mark_all_notifications_read_and_get_notifications_routes(self):
        app = FastAPI()
        app.include_router(router, prefix="/api")
        service = Mock()
        service.mark_all_notifications_read = AsyncMock(return_value=True)
        service.mark_notification_read = AsyncMock(side_effect=RuntimeError("db down"))
        service.get_notifications = AsyncMock(return_value=[{"id": 1}])

        headers = {"Authorization": f"Bearer {create_access_token(7)}"}

        with patch(
            "app.routers.notification_router.NotificationService",
            return_value=service,
        ):
            with TestClient(app) as client:
                ok_all = client.post(
                    "/api/7/projects/1/notifications/mark-all-read", headers=headers
                )
                self.assertEqual(ok_all.status_code, 200)
                self.assertTrue(ok_all.json()["success"])

                service.mark_all_notifications_read = AsyncMock(return_value=False)
                miss_all = client.post(
                    "/api/7/projects/1/notifications/mark-all-read", headers=headers
                )
                self.assertEqual(miss_all.status_code, 500)

                err_one = client.post(
                    "/api/7/projects/1/notifications/10/mark-read",
                    headers=headers,
                )
                self.assertEqual(err_one.status_code, 500)

                ok_get = client.get("/api/7/notifications", headers=headers)
                self.assertEqual(ok_get.status_code, 200)
                self.assertEqual(ok_get.json()["notifications"], [{"id": 1}])

                service.get_notifications = AsyncMock(return_value=None)
                none_get = client.get("/api/7/notifications", headers=headers)
                self.assertEqual(none_get.status_code, 500)


class NotificationRepositoryEdgeTests(unittest.TestCase):
    def test_update_validation_and_empty_updates(self):
        repo = NotificationRepository(connection_factory=lambda: None)
        cursor = Mock()
        with self.assertRaises(ValueError):
            repo.update_notification_user_records(cursor, 7, 1, {"bad": "x"})
        self.assertFalse(repo.update_notification_user_records(cursor, 7, 1, {}))

    def test_get_notifications_branches_and_errors(self):
        repo_no_conn = NotificationRepository(connection_factory=lambda: None)
        self.assertEqual(repo_no_conn.get_notifications(7, []), [])

        conn = Mock()
        conn.cursor.return_value.fetchall.return_value = [
            (
                11,
                "Feedback note",
                datetime(2026, 11, 20, 9, 0),
                99,
                5,
                "feedback",
                "read",
                "Task T",
                None,
                None,
                42,
                "Needs detail",
            )
        ]
        repo = NotificationRepository(connection_factory=lambda: conn)
        items = repo.get_notifications(7, [])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0].kind, "feedback")
        self.assertEqual(items[0].feedback_id, 42)
        self.assertIsNone(items[0].actor_id)
        self.assertFalse(items[0].unread)
        conn.close.assert_called_once()

        bad_conn = Mock()
        bad_conn.cursor.side_effect = RuntimeError("query failed")
        bad_repo = NotificationRepository(connection_factory=lambda: bad_conn)
        with self.assertRaises(RuntimeError):
            bad_repo.get_notifications(7, [])
        bad_conn.close.assert_called_once()

    def test_mark_all_and_mark_one_and_recipients_error_paths(self):
        repo_no_conn = NotificationRepository(connection_factory=lambda: None)
        self.assertIsNone(repo_no_conn.mark_all_notifications_read(7, 1))
        with self.assertRaises(RuntimeError):
            repo_no_conn.mark_notification_read(7, 1, 10)
        self.assertEqual(repo_no_conn.get_notification_recipient_ids(10), [])

        conn_zero = Mock()
        conn_zero.cursor.return_value.rowcount = 0
        repo_zero = NotificationRepository(connection_factory=lambda: conn_zero)
        self.assertFalse(repo_zero.mark_all_notifications_read(7, 1))
        conn_zero.commit.assert_not_called()

        conn_err = Mock()
        conn_err.cursor.return_value.execute.side_effect = RuntimeError("boom")
        repo_err = NotificationRepository(connection_factory=lambda: conn_err)
        self.assertFalse(repo_err.mark_all_notifications_read(7, 1))
        conn_err.rollback.assert_called_once()

        with self.assertRaises(RuntimeError):
            repo_err.mark_notification_read(7, 1, 10)
        self.assertEqual(conn_err.rollback.call_count, 2)

        with self.assertRaises(RuntimeError):
            repo_err.get_notification_recipient_ids(10)

        conn_rec = Mock()
        conn_rec.cursor.return_value.fetchall.return_value = [(7,), (8,)]
        repo_rec = NotificationRepository(connection_factory=lambda: conn_rec)
        self.assertEqual(repo_rec.get_notification_recipient_ids(10), [7, 8])


class NotificationServiceAndSSETests(unittest.IsolatedAsyncioTestCase):
    async def test_notification_service_async_methods(self):
        backend = Mock()
        backend.get_notifications.return_value = ["n1"]
        backend.mark_all_notifications_read.return_value = True
        backend.get_notification_recipient_ids.return_value = [7, 8]

        service = NotificationService(backend=backend)
        service.database_services = Mock()
        service.database_services.projects.get_projects.return_value = [{"id": 1}]
        service.database_services.projects.get_manager_id.return_value = 99

        notes = await service.get_notifications(7)
        self.assertEqual(notes, ["n1"])
        backend.get_notifications.assert_called_once_with(
            7, [{"id": 1, "manager_id": 99}]
        )
        self.assertTrue(await service.mark_all_notifications_read(7, 1))
        self.assertEqual(service.get_notification_recipient_ids(5), [7, 8])

    async def test_sse_manager_connect_publish_disconnect(self):
        mgr = NotificationSSEManager()
        q1 = await mgr.connect(7)
        q2 = await mgr.connect(7)
        await mgr.publish(7)
        self.assertEqual(await q1.get(), "notification")
        self.assertEqual(await q2.get(), "notification")
        await mgr.disconnect(7, q1)
        self.assertIn(7, mgr.connections)
        await mgr.disconnect(7, q2)
        self.assertNotIn(7, mgr.connections)

    async def test_event_stream_emits_initial_and_queued_events(self):
        n_mgr = NotificationSSEManager()
        r_mgr = NotificationSSEManager()
        t_mgr = NotificationSSEManager()

        class ProjectScopedMgr:
            def __init__(self):
                self.queues = []

            async def connect(self, user_id: int, project_id: int):
                q = asyncio.Queue()
                self.queues.append(q)
                return q

            async def disconnect(self, user_id: int, project_id: int, queue):
                return None

        s_mgr = ProjectScopedMgr()
        e_mgr = ProjectScopedMgr()

        project = SimpleNamespace(
            summarization_status="running",
            extraction_status=AutoServiceStatus.IDLE,
        )
        proj_svc = Mock()
        proj_svc.get_project = AsyncMock(return_value=project)

        real_wait = asyncio.wait
        wait_calls = 0

        async def fast_wait(tasks, timeout=None, return_when=None):
            nonlocal wait_calls
            wait_calls += 1
            if wait_calls == 6:
                for t in tasks:
                    t.cancel()
                return set(), set(tasks)
            return await real_wait(tasks, timeout=1.0, return_when=return_when)

        with (
            patch("app.routers.notification_router.notification_sse_manager", n_mgr),
            patch("app.routers.notification_router.summary_status_sse_manager", s_mgr),
            patch("app.routers.notification_router.extraction_status_sse_manager", e_mgr),
            patch("app.routers.notification_router.reminder_sse_manager", r_mgr),
            patch("app.routers.notification_router.task_sse_manager", t_mgr),
            patch("app.routers.notification_router.ProjectService", return_value=proj_svc),
            patch("app.routers.notification_router.asyncio.wait", side_effect=fast_wait),
        ):
            resp = await event_stream(user_id=7, project_id=1)
            gen = resp.body_iterator
            chunks = []
            chunks.append(await gen.__anext__())
            chunks.append(await gen.__anext__())

            await n_mgr.publish(7)
            chunks.append(await gen.__anext__())
            await s_mgr.queues[0].put("done")
            chunks.append(await gen.__anext__())
            await e_mgr.queues[0].put("running")
            chunks.append(await gen.__anext__())
            await r_mgr.publish(7)
            chunks.append(await gen.__anext__())
            await t_mgr.publish(7)
            chunks.append(await gen.__anext__())
            chunks.append(await gen.__anext__())  # keep-alive
            await gen.aclose()

        joined = "".join(chunks)
        self.assertIn("event: summary_status\ndata: running", joined)
        self.assertIn("event: extraction_status\ndata: idle", joined)
        self.assertIn("event: notification", joined)
        self.assertIn("event: reminder", joined)
        self.assertIn("event: task", joined)
        self.assertIn(": keep-alive", joined)


class NotificationDispatcherAndListenerTests(unittest.IsolatedAsyncioTestCase):
    async def test_dispatcher_early_returns_and_full_dispatch(self):
        await dispatcher.handle_notification_event({})

        notif_svc = Mock()
        notif_svc.get_notification_recipient_ids.return_value = []
        with patch("app.services.notifications.dispatcher.NotificationService", return_value=notif_svc):
            await dispatcher.handle_notification_event({"notification_id": 1})

        notif_svc.get_notification_recipient_ids.return_value = [7]
        sse_mock = Mock()
        sse_mock.publish = AsyncMock()
        with (
            patch("app.services.notifications.dispatcher.NotificationService", return_value=notif_svc),
            patch("app.services.notifications.dispatcher.notification_sse_manager", sse_mock),
        ):
            await dispatcher.handle_notification_event({"notification_id": 1})
        sse_mock.publish.assert_awaited_once_with(7)

        proj_svc = Mock()
        proj_svc.get_project = AsyncMock(return_value=None)
        with (
            patch("app.services.notifications.dispatcher.NotificationService", return_value=notif_svc),
            patch("app.services.notifications.dispatcher.notification_sse_manager", sse_mock),
            patch("app.services.notifications.dispatcher.ProjectService", return_value=proj_svc),
        ):
            await dispatcher.handle_notification_event({"notification_id": 1, "project_id": 2})

        proj_svc.get_project = AsyncMock(
            return_value=SimpleNamespace(platform="discord", server_id="srv1")
        )
        proj_svc.get_project_members = AsyncMock(
            return_value=[
                {"user_id": 7, "messaging_account_id": "m7", "username": "u7", "private_channel_id": "p7"},
                {"user_id": 99, "messaging_account_id": "m99", "username": "u99", "private_channel_id": "p99"},
            ]
        )
        msg_svc = Mock()
        msg_svc.notify_task_assigned = AsyncMock()
        with (
            patch("app.services.notifications.dispatcher.NotificationService", return_value=notif_svc),
            patch("app.services.notifications.dispatcher.notification_sse_manager", sse_mock),
            patch("app.services.notifications.dispatcher.ProjectService", return_value=proj_svc),
            patch("app.services.notifications.dispatcher.MessagingService", return_value=msg_svc),
        ):
            await dispatcher.handle_notification_event(
                {"notification_id": 1, "project_id": 2, "content": "New task"}
            )
        msg_svc.notify_task_assigned.assert_awaited_once()

    def test_listener_worker_processes_messages_and_errors(self):
        stop_event = threading.Event()
        payload = json.dumps([{"notification_id": 1, "project_id": 2}]).encode("utf-16-le")
        rows = [
            None,
            SimpleNamespace(conversation_handle="h1", message_type_name="//UniFlow/Notification", message_body=payload),
            SimpleNamespace(conversation_handle="h2", message_type_name="http://schemas.microsoft.com/SQL/ServiceBroker/EndDialog", message_body=b""),
            SimpleNamespace(conversation_handle="h3", message_type_name="http://schemas.microsoft.com/SQL/ServiceBroker/Error", message_body=b"err"),
        ]
        call_idx = 0
        cursor = Mock()

        def fetchone():
            nonlocal call_idx
            if call_idx < len(rows):
                item = rows[call_idx]
                call_idx += 1
                return item
            stop_event.set()
            raise RuntimeError("stop loop")

        cursor.fetchone.side_effect = fetchone
        conn = Mock()
        conn.cursor.return_value = cursor
        future = Mock()

        with (
            patch("app.database.service_broker.pyodbc.connect", return_value=conn),
            patch("app.services.notifications.listener.handle_notification_event", new=Mock(return_value="coro")),
            patch("app.database.service_broker.asyncio.run_coroutine_threadsafe", return_value=future),
        ):
            listener.notification_worker(Mock(), stop_event)

        future.result.assert_called_once()
        self.assertEqual(conn.commit.call_count, 3)
        conn.rollback.assert_called_once()
        conn.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
