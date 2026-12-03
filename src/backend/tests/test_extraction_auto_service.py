import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from app.services.extraction.service import ExtractionService


class ExtractionAutoServiceTests(unittest.TestCase):
    def test_service_owns_extraction_repository_by_default(self):
        with patch(
            "app.services.extraction.repository.ExtractionRepository"
        ) as repository_class:
            service = ExtractionService()

        repository_class.assert_called_once_with()
        self.assertIs(service.backend, repository_class.return_value)

    def test_auto_extract_saves_candidates_and_updates_extraction_time(self):
        task = object()
        client = Mock()
        extracted = SimpleNamespace(no_task_reason=None, tasks=[task])

        with (
            patch(
                "app.services.projects.service.ProjectService"
            ) as project_service_class,
            patch(
                "app.services.messaging.service.MessagingService.get_discord_messages",
                new_callable=AsyncMock,
                return_value=[{"content": "Do the task"}],
            ),
            patch(
                "app.services.ai.gemini.GeminiService.extract_task",
                return_value=extracted,
            ) as extract_tasks,
            patch(
                "app.services.extraction.repository.ExtractionRepository"
            ) as repository_class,
        ):
            project_service = project_service_class.return_value
            project_service.get_server_platform.return_value = "Discord"
            project_service.get_server_id.return_value = "server-1"
            project_service.get_project_sprint_names.return_value = ["Sprint 1"]
            project_service.get_project_purpose_descriptions.return_value = ["Testing"]
            result = asyncio.run(
                ExtractionService().auto_extract_task(client, project_id=12)
            )

        self.assertEqual(result, [task])
        extract_tasks.assert_called_once_with(
            client, ["Testing"], ["Sprint 1"], [{"content": "Do the task"}]
        )
        repository = repository_class.return_value
        repository.save_extracted_task.assert_called_once_with(task, 12)
        repository.update_latest_extraction_time.assert_called_once_with("server-1")


if __name__ == "__main__":
    unittest.main()
