"""Exercise the actual worker entry points without a live SQL Server or sleeps."""

import json
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, call, patch

import pyodbc

from app.database import service_broker
from app.services.notifications import listener as notifications
from app.services.performance_review import listener as reviews
from app.services.projects import listener as projects
from app.services.tasks import listener as tasks


class ServiceBrokerReconnectTests(unittest.TestCase):
    def setUp(self):
        self.connect = self.enterContext(patch.object(service_broker.pyodbc, "connect"))
        self.log = self.enterContext(patch.object(service_broker, "logger"))

    def test_all_six_workers_reconnect_and_dispatch_on_the_new_connection(self):
        scheduler = Mock()
        workers = [
            (projects, "ProjectScheduler", projects.project_scheduler_worker,
             "handle_project_event", (scheduler,)),
            (projects, "SummaryStatus", projects.summarization_status_worker,
             "handle_summarization_status_event", ()),
            (projects, "ExtractionStatus", projects.extraction_status_worker,
             "handle_extraction_status_event", ()),
            (notifications, "Notification", notifications.notification_worker,
             "handle_notification_event", ()),
            (tasks, "Task", tasks.task_worker, "handle_task_event", ()),
            (reviews, "PerformanceReviewScheduler", reviews.performance_review_scheduler_worker,
             "handle_performance_review_scheduler_event", (scheduler,)),
        ]
        events = [{"project_id": 1}, {"project_id": 2}]
        for module, queue, worker, handler_name, args in workers:
            with self.subTest(queue=queue):
                stop = Mock()
                stop.is_set.side_effect = [False, False, True]
                stop.wait.return_value = False
                broken, healthy = Mock(), Mock()
                broken.cursor.return_value.execute.side_effect = pyodbc.OperationalError("08S01")
                broken.rollback.side_effect = pyodbc.Error("IMC06")
                broken.close.side_effect = pyodbc.Error("IMC06")
                healthy.cursor.return_value.fetchone.return_value = SimpleNamespace(
                    message_type_name=f"//UniFlow/{queue}",
                    message_body=json.dumps(events).encode("utf-16-le"),
                )
                self.connect.reset_mock()
                self.connect.side_effect = [broken, healthy]
                with (
                    patch.object(module, handler_name, new_callable=Mock) as handler,
                    patch.object(service_broker.asyncio, "run_coroutine_threadsafe") as submit,
                ):
                    worker(Mock(), stop, *args)
                self.assertEqual(self.connect.call_count, 2)
                broken.cursor.return_value.execute.assert_called_once()
                broken.close.assert_called_once()
                stop.wait.assert_called_once_with(2)
                sql = healthy.cursor.return_value.execute.call_args.args[0]
                self.assertIn(f"FROM dbo.UniFlow{queue}Queue", sql)
                expected = [call(events, scheduler)] if args else [call(e) for e in events]
                self.assertEqual(handler.call_args_list, expected)
                self.assertEqual(submit.return_value.result.call_count, len(expected))
                healthy.commit.assert_called_once()
                healthy.close.assert_called_once()

    def test_backoff_caps_and_resets_only_after_successful_receive(self):
        stop = Mock()
        stop.is_set.side_effect = [False] * 9 + [True]
        stop.wait.return_value = False
        broken = Mock()
        broken.cursor.side_effect = pyodbc.Error("IMC06")
        healthy = Mock()
        healthy.cursor.return_value.fetchone.side_effect = [None, pyodbc.Error("08S01")]
        self.connect.side_effect = [None, pyodbc.Error("08001")] + [broken] * 5 + [healthy]
        tasks.task_worker(Mock(), stop)
        self.assertEqual(stop.wait.call_args_list, [call(t) for t in (2, 4, 8, 16, 32, 60, 60, 2)])
        self.assertEqual(self.connect.call_count, 8)
        self.assertEqual(self.log.exception.call_count, 2)
        self.log.info.assert_called_once()
        healthy.close.assert_called_once()

    def test_handler_error_keeps_the_healthy_queue_connection(self):
        stop = Mock()
        stop.is_set.side_effect = [False, False, True]
        connection = self.connect.return_value
        connection.cursor.return_value.fetchone.return_value = SimpleNamespace(
            message_type_name="//UniFlow/Notification",
            message_body=json.dumps([{"notification_id": 1}]).encode("utf-16-le"),
        )
        with (
            patch.object(notifications, "handle_notification_event", new_callable=Mock),
            patch.object(service_broker.asyncio, "run_coroutine_threadsafe") as submit,
        ):
            submit.return_value.result.side_effect = [ValueError("Discord server missing"), None]
            notifications.notification_worker(Mock(), stop)
        self.connect.assert_called_once()
        stop.wait.assert_not_called()
        connection.rollback.assert_called_once()
        connection.commit.assert_called_once()
        connection.close.assert_called_once()

    def test_shutdown_interrupts_reconnect_wait(self):
        stop = threading.Event()
        self.connect.side_effect = pyodbc.Error("08001")
        with patch.object(stop, "wait", return_value=True) as wait:
            notifications.notification_worker(Mock(), stop)
        wait.assert_called_once_with(2)
        self.connect.assert_called_once()

    def test_stopped_worker_never_opens_connection(self):
        stop = threading.Event()
        stop.set()
        projects.summarization_status_worker(Mock(), stop)
        self.connect.assert_not_called()
