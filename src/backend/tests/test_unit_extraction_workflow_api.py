"""API unit tests for extracting, promoting, and discarding task candidates."""

import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.task import TaskError
from app.routers.task_router import router
from app.schemas.task import ExtractedTaskResponse
from app.utils.auth_token import get_current_user_id


URL = "/api/7/projects/1/extracted-tasks"
CANDIDATE = ExtractedTaskResponse(
    id=31,
    title="Review the prototype",
    description="Check the interactive draft.",
    user_id=7,
    due_date="2026-12-10T23:59:00+07:00",
    purpose_id=5,
    sprint_id=None,
    attachments=["https://example.com/spec.pdf"],
)


class ExtractionWorkflowApiTests(unittest.TestCase):
    def setUp(self):
        self.extraction = Mock()
        self.extraction.get_extracted_tasks = AsyncMock(return_value=[CANDIDATE])
        self.extraction.get_extracted_task = AsyncMock(return_value=CANDIDATE)
        self.extraction.delete_extracted_task = AsyncMock(return_value=True)

        self.task_service = Mock()
        self.task_service.create = AsyncMock(return_value=CANDIDATE)

        extraction_patcher = patch(
            "app.routers.task_router.ExtractionService",
            return_value=self.extraction,
        )
        task_patcher = patch(
            "app.routers.task_router.TaskService",
            return_value=self.task_service,
        )
        extraction_patcher.start()
        task_patcher.start()
        self.addCleanup(extraction_patcher.stop)
        self.addCleanup(task_patcher.stop)

        app = FastAPI()
        app.dependency_overrides[get_current_user_id] = lambda: 7
        app.include_router(router, prefix="/api")
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_promote_maps_task_error_and_rejects_mismatch(self):
        self.task_service.create.side_effect = TaskError(
            403, "Only project managers can assign tasks."
        )
        forbidden = self.client.post(f"{URL}/31/promote")
        self.assertEqual(forbidden.status_code, 403)
        self.assertIn("managers", forbidden.json()["detail"])

        self.task_service.create.side_effect = None
        mismatch = self.client.post("/api/99/projects/1/extracted-tasks/31/promote")
        self.assertEqual(mismatch.status_code, 403)

    def test_list_extracted_tasks_returns_candidates_and_empty_list(self):
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[0]["id"], 31)

        self.extraction.get_extracted_tasks.return_value = []
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_list_extracted_tasks_reports_repository_unavailable_as_500(self):
        self.extraction.get_extracted_tasks.return_value = None
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 500)

    def test_promote_creates_official_task_then_deletes_candidate(self):
        response = self.client.post(f"{URL}/31/promote")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["success"])

        create_request = self.task_service.create.call_args.kwargs["request"]
        self.assertFalse(create_request.personal)
        self.assertEqual(create_request.user_id, 7)
        self.assertEqual(create_request.description, "Check the interactive draft.")
        self.extraction.delete_extracted_task.assert_awaited_once_with(31)

    def test_promote_missing_candidate_answers_404(self):
        self.extraction.get_extracted_task.return_value = None
        response = self.client.post(f"{URL}/404/promote")
        self.assertEqual(response.status_code, 404)
        self.task_service.create.assert_not_awaited()
        self.extraction.delete_extracted_task.assert_not_awaited()

    def test_promote_failed_creation_answers_500(self):
        self.task_service.create.return_value = None
        response = self.client.post(f"{URL}/31/promote")
        self.assertEqual(response.status_code, 500)
        self.extraction.delete_extracted_task.assert_not_awaited()

    def test_discard_deletes_candidate_or_answers_500_when_missing(self):
        response = self.client.delete(f"{URL}/31")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["success"])
        self.extraction.delete_extracted_task.assert_awaited_once_with(31)

        self.extraction.delete_extracted_task.reset_mock()
        self.extraction.delete_extracted_task.return_value = False
        response = self.client.delete(f"{URL}/404")
        self.assertEqual(response.status_code, 500)

    def test_discard_rejects_user_id_mismatch(self):
        response = self.client.delete("/api/99/projects/1/extracted-tasks/31")
        self.assertEqual(response.status_code, 403)
        self.extraction.delete_extracted_task.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
