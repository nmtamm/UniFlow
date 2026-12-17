import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from app.schemas.project import AutoServiceStatus
from app.services.extraction.service import ExtractionService


class ExtractionAutoServiceTests(unittest.TestCase):

    def test_service_owns_extraction_repository_by_default(self):
        with patch("app.services.extraction.service.DatabaseServices") as db_services_cls:
            service = ExtractionService()

        db_services_cls.assert_called_once_with()
        self.assertIs(service.backend, db_services_cls.return_value.extraction)

    def test_auto_extract_saves_candidates_and_updates_extraction_time(self):
        task = object()
        client = Mock()
        extracted = SimpleNamespace(no_task_reason=None, tasks=[task])
        project = SimpleNamespace(
            platform="Discord",
            server_id="server-1",
            latest_extraction_time=None,
            max_messages_per_llm_run=50,
        )

        with (
            patch("app.services.extraction.service.DatabaseServices") as db_services_cls,
            patch("app.services.extraction.service.MessagingService") as messaging_cls,
        ):
            db = db_services_cls.return_value
            db.projects.get_project.return_value = project
            messaging_cls.return_value.get_discord_messages = AsyncMock(
                return_value=[{"content": "Do the task"}]
            )

            service = ExtractionService()
            service.external_services = Mock()
            service.external_services.gemini.extract_task.return_value = extracted

            result = asyncio.run(
                service.auto_extract_task(
                    client,
                    project_id=12,
                    sprints=["Sprint 1"],
                    purposes=["Testing"],
                )
            )

        self.assertEqual(result, [task])
        service.external_services.gemini.extract_task.assert_called_once_with(
            client, ["Testing"], ["Sprint 1"], [{"content": "Do the task"}]
        )
        db.extraction.save_extracted_task.assert_called_once_with(task, 12)
        db.projects.update_latest_extraction_time.assert_called_once_with("server-1")
        db.projects.update_project_extraction_status.assert_any_call(
            project_id=12, status=AutoServiceStatus.PROCESSING
        )
        db.projects.update_project_extraction_status.assert_any_call(
            project_id=12, status=AutoServiceStatus.COMPLETED
        )

    def test_auto_extract_batches_messages_and_skips_no_task_batches(self):
        first = SimpleNamespace(no_task_reason="No actionable tasks.", tasks=[])
        second_task = object()
        second = SimpleNamespace(no_task_reason=None, tasks=[second_task])
        project = SimpleNamespace(
            platform="Discord",
            server_id="server-1",
            latest_extraction_time=None,
            max_messages_per_llm_run=2,
        )

        with (
            patch("app.services.extraction.service.DatabaseServices") as db_services_cls,
            patch("app.services.extraction.service.MessagingService") as messaging_cls,
        ):
            db = db_services_cls.return_value
            db.projects.get_project.return_value = project
            messaging_cls.return_value.get_discord_messages = AsyncMock(
                return_value=[
                    {"content": "No work"},
                    {"content": "Still no work"},
                    {"content": "Create the report"},
                    {"content": "Report due Friday"},
                ]
            )

            service = ExtractionService()
            service.external_services = Mock()
            service.external_services.gemini.extract_task.side_effect = [first, second]

            result = asyncio.run(
                service.auto_extract_task(
                    Mock(),
                    project_id=12,
                    sprints=["Sprint 1"],
                    purposes=["Reporting"],
                )
            )

        self.assertEqual(result, [second_task])
        calls = service.external_services.gemini.extract_task.call_args_list
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0].args[3], [{"content": "No work"}, {"content": "Still no work"}])
        self.assertEqual(calls[1].args[3], [{"content": "Create the report"}, {"content": "Report due Friday"}])
        db.extraction.save_extracted_task.assert_called_once_with(second_task, 12)
        db.projects.update_latest_extraction_time.assert_called_once_with("server-1")
        db.projects.update_project_extraction_status.assert_any_call(
            project_id=12, status=AutoServiceStatus.COMPLETED
        )

    def test_auto_extract_rejects_unknown_project_and_platform(self):
        client = Mock()

        with patch("app.services.extraction.service.DatabaseServices") as db_services_cls:
            db = db_services_cls.return_value
            db.projects.get_project.return_value = None
            service = ExtractionService()
            with self.assertRaises(ValueError):
                asyncio.run(
                    service.auto_extract_task(
                        client,
                        project_id=999,
                        sprints=None,
                        purposes=None,
                    )
                )

        with patch("app.services.extraction.service.DatabaseServices") as db_services_cls:
            db = db_services_cls.return_value
            db.projects.get_project.return_value = SimpleNamespace(
                platform="Email",
                server_id="server-1",
                latest_extraction_time=None,
                max_messages_per_llm_run=50,
            )
            service = ExtractionService()
            with self.assertRaises(ValueError):
                asyncio.run(
                    service.auto_extract_task(
                        client,
                        project_id=12,
                        sprints=None,
                        purposes=None,
                    )
                )


if __name__ == "__main__":
    unittest.main()
