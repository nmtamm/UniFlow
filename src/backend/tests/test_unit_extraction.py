import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from app.error.extraction import ExtractionError
from app.schemas.project import AutoServiceStatus
from app.schemas.task import ExtractedTask, ExtractedTaskResponse
from app.services.extraction.repository import ExtractionRepository
from app.services.extraction.service import ExtractionService


def _extracted_task(**overrides):
    fields = dict(
        title="Task",
        description="Desc",
        assigned_time="",
        due_date="",
        user_id="",
        sprint="",
        purpose="",
        attachments=[],
    )
    fields.update(overrides)
    return ExtractedTask(**fields)


class ExtractionRepositoryUnitTests(unittest.TestCase):
    def _make_repo(self, conn=None):
        if conn is None:
            conn = Mock()
            conn.cursor.return_value.rowcount = 1
        return ExtractionRepository(connection_factory=lambda: conn), conn

    def test_connection_raises_503_when_unavailable(self):
        repo = ExtractionRepository(connection_factory=lambda: None)
        with self.assertRaises(ExtractionError) as ctx:
            with repo.connection():
                pass
        self.assertEqual(ctx.exception.status_code, 503)

    def test_update_temp_extracted_task_record_validations_and_user_selector(self):
        cursor = Mock()
        cursor.rowcount = 1

        with self.assertRaisesRegex(ValueError, "Unsupported Temp_Extracted_Task"):
            ExtractionRepository.update_temp_extracted_task_record(
                cursor, {"bad_col": 1}, task_id=1
            )

        with self.assertRaisesRegex(ValueError, "exactly one extracted-task selector"):
            ExtractionRepository.update_temp_extracted_task_record(
                cursor, {"title": "x"}
            )

        with self.assertRaisesRegex(ValueError, "exactly one extracted-task selector"):
            ExtractionRepository.update_temp_extracted_task_record(
                cursor, {"title": "x"}, task_id=1, user_id=2
            )

        self.assertFalse(
            ExtractionRepository.update_temp_extracted_task_record(
                cursor, {}, task_id=1
            )
        )

        self.assertTrue(
            ExtractionRepository.update_temp_extracted_task_record(
                cursor, {"title": "New"}, user_id=9
            )
        )
        self.assertIn("WHERE [user_id] = ?", cursor.execute.call_args.args[0])
        self.assertEqual(cursor.execute.call_args.args[1:], ("New", 9))

    def test_normalize_optional_variants(self):
        repo, _ = self._make_repo()
        self.assertIsNone(repo.normalize_optional(None))
        self.assertIsNone(repo.normalize_optional("  "))
        self.assertIsNone(repo.normalize_optional("Null"))
        self.assertIsNone(repo.normalize_optional("NONE"))
        self.assertEqual(repo.normalize_optional("  Sprint 1 "), "Sprint 1")
        self.assertEqual(repo.normalize_optional(42), 42)

    def test_save_extracted_task_commits_with_purpose_sprint_user_and_attachments(self):
        repo, conn = self._make_repo()
        cursor = conn.cursor.return_value
        cursor.fetchone.side_effect = [(10,), (20,), (30,), (99,)]

        task = _extracted_task(
            title="Implement feature",
            description="Details",
            due_date="2026-05-01T12:00:00+00:00",
            user_id="msg-user-1",
            sprint="Sprint 1",
            purpose="Backend",
            attachments=["key/a.png", "key/b.png"],
        )

        repo.save_extracted_task(task, project_id=5)

        self.assertFalse(conn.autocommit)
        conn.commit.assert_called_once_with()
        conn.close.assert_called_once_with()
        executed_sql = [c.args[0] for c in cursor.execute.call_args_list]
        self.assertTrue(any("FROM Purpose" in s for s in executed_sql))
        self.assertTrue(any("FROM Sprint" in s for s in executed_sql))
        self.assertTrue(any("FROM Project_Member" in s for s in executed_sql))
        self.assertTrue(any("INSERT INTO Temp_Extracted_Task_Resource" in s for s in executed_sql))

    def test_insert_candidate_errors_and_fallbacks(self):
        repo, conn = self._make_repo()
        cursor = conn.cursor.return_value

        # Missing purpose
        cursor.fetchone.return_value = None
        with self.assertRaisesRegex(ValueError, "Purpose 'Missing' not found"):
            repo.insert_candidate(
                cursor,
                _extracted_task(title="t", purpose="Missing"),
                project_id=1,
            )

        # Missing sprint
        cursor.fetchone.side_effect = [None]
        with self.assertRaisesRegex(ValueError, "Sprint 'Missing' not found"):
            repo.insert_candidate(
                cursor,
                _extracted_task(title="t", sprint="Missing"),
                project_id=1,
            )

        # Missing user -> warning + user_id=None; invalid due_date -> None; blank due_date -> None
        cursor.fetchone.side_effect = [None, (55,)]
        with self.assertLogs("app.services.extraction.repository", level="WARNING"):
            repo.insert_candidate(
                cursor,
                _extracted_task(
                    title="t",
                    user_id="unknown-msg-id",
                    due_date="not-a-date",
                ),
                project_id=1,
            )

        cursor.fetchone.side_effect = [(56,)]
        dt_task = _extracted_task(title="t2", due_date="   ")
        repo.insert_candidate(cursor, dt_task, project_id=1)

        cursor.fetchone.side_effect = [(57,)]
        aware_dt_task = SimpleNamespace(
            title="t3",
            description="d",
            assigned_time="",
            due_date=datetime(2026, 5, 1, 12, 0, tzinfo=timezone.utc),
            user_id=None,
            sprint=None,
            purpose=None,
            attachments=[],
        )
        repo.insert_candidate(cursor, aware_dt_task, project_id=1)

    def test_save_extracted_task_resource_success_and_error(self):
        repo, conn = self._make_repo()
        repo.save_extracted_task_resource(12, ["u1", "u2"])
        self.assertEqual(conn.cursor.return_value.execute.call_count, 2)
        conn.commit.assert_called_once_with()

        conn.cursor.return_value.execute.side_effect = RuntimeError("db err")
        with self.assertLogs("app.services.extraction.repository", level="ERROR"):
            repo.save_extracted_task_resource(12, ["u1"])

    def test_get_extracted_tasks_variants(self):
        repo_none = ExtractionRepository(connection_factory=lambda: None)
        self.assertIsNone(repo_none.get_extracted_tasks(1))

        repo, conn = self._make_repo()
        cursor = conn.cursor.return_value
        cursor.fetchall.side_effect = [
            [
                (
                    1,
                    "Title",
                    5,
                    "Desc",
                    None,
                    datetime(2026, 5, 1, 10, 0),
                    2,
                    3,
                    4,
                )
            ],
            [(101, 1, "att/1.pdf")],
        ]
        tasks = repo.get_extracted_tasks(5)
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0].model_dump()["project_id"], 5)
        self.assertEqual(tasks[0].id, 1)
        self.assertEqual(tasks[0].attachments, ["att/1.pdf"])
        conn.close.assert_called()

        # Exception branch
        conn2 = Mock()
        conn2.cursor.return_value.execute.side_effect = RuntimeError("boom")
        repo_err = ExtractionRepository(connection_factory=lambda: conn2)
        with self.assertLogs("app.services.extraction.repository", level="ERROR"):
            self.assertIsNone(repo_err.get_extracted_tasks(5))
        conn2.close.assert_called_once_with()

    def test_delete_extracted_task_resource_variants(self):
        repo, conn = self._make_repo()
        cursor = conn.cursor.return_value
        cursor.rowcount = 2
        self.assertTrue(repo.delete_extracted_task_resource(7))
        conn.commit.assert_called_once_with()

        cursor.rowcount = 0
        with self.assertLogs("app.services.extraction.repository", level="WARNING"):
            self.assertFalse(repo.delete_extracted_task_resource(7))

        cursor.execute.side_effect = RuntimeError("err")
        with self.assertLogs("app.services.extraction.repository", level="ERROR"):
            self.assertFalse(repo.delete_extracted_task_resource(7))

    def test_edit_extracted_task_normalizes_zero_sprint_and_purpose(self):
        repo, conn = self._make_repo()
        task = ExtractedTaskResponse(
            id=7,
            title="T",
            description="D",
            due_date=None,
            user_id=1,
            project_id=2,
            sprint_id=0,
            purpose_id=0,
            attachments=[],
        )
        self.assertTrue(repo.edit_extracted_task(task))
        self.assertIsNone(task.sprint_id)
        self.assertIsNone(task.purpose_id)

    def test_list_extracted_resources_none_connection(self):
        repo = ExtractionRepository(connection_factory=lambda: None)
        self.assertIsNone(repo.list_extracted_resources(1))


class ExtractionServiceUnitTests(unittest.IsolatedAsyncioTestCase):
    def _make_service(self):
        backend = Mock()
        with patch("app.services.extraction.service.DatabaseServices") as db_cls, patch(
            "app.services.extraction.service.ExternalServices"
        ) as ext_cls:
            service = ExtractionService(backend=backend)
        return service, backend, db_cls.return_value, ext_cls.return_value

    async def test_get_extracted_tasks_and_single_task(self):
        service, backend, _, ext = self._make_service()
        ext.backblaze.get_backblaze_url.side_effect = lambda k: f"https://b2/{k}"

        backend.get_extracted_tasks.return_value = []
        self.assertEqual(await service.get_extracted_tasks(1), [])

        backend.get_extracted_tasks.return_value = None
        self.assertIsNone(await service.get_extracted_task(1, 99))

        t1 = ExtractedTaskResponse(
            id=10,
            title="A",
            description="D",
            project_id=1,
            purpose_id=None,
            sprint_id=None,
            attachments=["k1"],
        )
        backend.get_extracted_tasks.return_value = [t1]
        res = await service.get_extracted_tasks(1)
        self.assertEqual(res[0].attachments, ["https://b2/k1"])

        backend.get_extracted_tasks.return_value = [t1]
        self.assertEqual((await service.get_extracted_task(1, 10)).id, 10)
        self.assertIsNone(await service.get_extracted_task(1, 999))

    async def test_delete_extracted_task_success_warning_and_failure(self):
        service, backend, _, _ = self._make_service()

        backend.delete_extracted_task_resource.return_value = False
        backend.delete_extracted_task.return_value = True
        with self.assertLogs("app.services.extraction.service", level="WARNING"):
            self.assertTrue(await service.delete_extracted_task(5))

        backend.delete_extracted_task_resource.return_value = True
        backend.delete_extracted_task.return_value = False
        with self.assertRaises(ExtractionError) as ctx:
            await service.delete_extracted_task(5)
        self.assertEqual(ctx.exception.status_code, 500)

    async def test_auto_extract_task_validation_errors(self):
        service, _, db, _ = self._make_service()

        db.projects.get_project.return_value = None
        with self.assertRaisesRegex(ValueError, "Project with ID 1 not found"):
            await service.auto_extract_task(Mock(), 1, None, None)

        db.projects.get_project.return_value = SimpleNamespace(
            platform=None, latest_extraction_time=None, server_id="s1"
        )
        with self.assertRaisesRegex(ValueError, "Server with ID 1 not found"):
            await service.auto_extract_task(Mock(), 1, None, None)

        db.projects.get_project.return_value = SimpleNamespace(
            platform="Slack", latest_extraction_time=None, server_id="s1"
        )
        with self.assertRaisesRegex(ValueError, "Unsupported messaging platform"):
            await service.auto_extract_task(Mock(), 1, None, None)

    async def test_auto_extract_task_discord_and_telegram_batches(self):
        service, backend, db, ext = self._make_service()
        db.projects.get_project.return_value = SimpleNamespace(
            platform="Discord",
            latest_extraction_time="2026-01-01T00:00:00Z",
            server_id="srv-1",
            max_messages_per_llm_run=2,
        )

        msg_service = Mock()
        msg_service.get_discord_messages = AsyncMock(return_value=["m1", "m2", "m3", "m4", "m5"])
        msg_service.get_telegram_messages = AsyncMock(return_value=["t1"])

        task_obj = _extracted_task(title="Do X")
        ext.gemini.extract_task.side_effect = [
            None,
            SimpleNamespace(no_task_reason=None, tasks=[]),
            SimpleNamespace(no_task_reason=None, tasks=[task_obj]),
        ]

        with patch("app.services.extraction.service.MessagingService", return_value=msg_service):
            result = await service.auto_extract_task(Mock(), 1, ["S1"], ["P1"])

        self.assertEqual(len(result), 1)
        backend.save_extracted_task.assert_called_once_with(task_obj, 1)
        db.projects.update_latest_extraction_time.assert_called_once_with("srv-1")
        db.projects.update_project_extraction_status.assert_any_call(
            project_id=1, status=AutoServiceStatus.PROCESSING
        )
        db.projects.update_project_extraction_status.assert_any_call(
            project_id=1, status=AutoServiceStatus.COMPLETED
        )

        # Telegram path
        db.projects.get_project.return_value = SimpleNamespace(
            platform="Telegram",
            latest_extraction_time=None,
            server_id="tg-1",
            max_messages_per_llm_run=5,
        )
        ext.gemini.extract_task.side_effect = [
            SimpleNamespace(no_task_reason="no tasks", tasks=None)
        ]
        with patch("app.services.extraction.service.MessagingService", return_value=msg_service):
            tg_result = await service.auto_extract_task(Mock(), 2, None, None)
        self.assertEqual(tg_result, [])
        msg_service.get_telegram_messages.assert_awaited_once_with("tg-1", None)


if __name__ == "__main__":
    unittest.main()
