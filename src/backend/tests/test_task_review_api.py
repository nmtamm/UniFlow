import unittest
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.routers.task_router import router as task_router
from app.schemas.task import TaskResponse, TaskStatusUpdateRequest
from app.services.task_services import update_task_status_service
from app.utils.auth_token import get_current_user_id


def task_payload(*, personal=False, status="in-review", owner=2):
    return TaskResponse(
        id=10,
        title="Review implementation",
        description="Submitted work",
        assigned_time="2026-11-20T00:00:00Z",
        due_date="2026-11-22T23:59:00+07:00",
        personal=personal,
        user_id=owner,
        project_id=1,
        sprint_id=None,
        purpose_id=None,
        attachments=[],
        status=status,
        parent_task_id=None,
        review=None,
    )


class TaskReviewServiceTests(unittest.TestCase):
    @patch("app.services.task_services.update_task_status_atomic", return_value=True)
    @patch("app.services.task_services.get_role", return_value="Manager")
    @patch("app.services.task_services.get_task_by_id")
    def test_manager_accept_saves_trimmed_review(self, get_task, get_role, atomic):
        get_task.return_value = task_payload()
        request = TaskStatusUpdateRequest(
            expected_status="in-review",
            status="done",
            review="  Looks complete.  ",
        )
        result = update_task_status_service(10, request, user_id=1, project_id=1)
        self.assertEqual(result.review, "Looks complete.")
        atomic.assert_called_once_with(10, "in-review", "done", "Looks complete.")

    @patch("app.services.task_services.update_task_status_atomic")
    @patch("app.services.task_services.get_role", return_value="Member")
    @patch("app.services.task_services.get_task_by_id")
    def test_non_manager_cannot_accept_project_task(self, get_task, get_role, atomic):
        get_task.return_value = task_payload()
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="Approved"
        )
        with self.assertRaises(HTTPException) as exc:
            update_task_status_service(10, request, user_id=2, project_id=1)
        self.assertEqual(exc.exception.status_code, 403)
        atomic.assert_not_called()

    @patch("app.services.task_services.update_task_status_atomic")
    @patch("app.services.task_services.get_role", return_value="Manager")
    @patch("app.services.task_services.get_task_by_id")
    def test_manager_accept_requires_nonempty_review(self, get_task, get_role, atomic):
        get_task.return_value = task_payload()
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="   "
        )
        with self.assertRaises(HTTPException) as exc:
            update_task_status_service(10, request, user_id=1, project_id=1)
        self.assertEqual(exc.exception.status_code, 400)
        atomic.assert_not_called()

    @patch("app.services.task_services.update_task_status_atomic", return_value=True)
    @patch("app.services.task_services.get_task_by_id")
    def test_personal_owner_can_complete_without_review(self, get_task, atomic):
        get_task.return_value = task_payload(personal=True)
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review=None
        )
        result = update_task_status_service(10, request, user_id=2, project_id=1)
        self.assertIsNone(result.review)
        atomic.assert_called_once_with(10, "in-review", "done", None)

    @patch("app.services.task_services.update_task_status_atomic")
    @patch("app.services.task_services.get_task_by_id")
    def test_other_user_cannot_complete_personal_task(self, get_task, atomic):
        get_task.return_value = task_payload(personal=True)
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="done"
        )
        with self.assertRaises(HTTPException) as exc:
            update_task_status_service(10, request, user_id=1, project_id=1)
        self.assertEqual(exc.exception.status_code, 403)
        atomic.assert_not_called()


class TaskReviewRouterTests(unittest.TestCase):
    def test_task_reads_reject_a_user_id_that_differs_from_bearer_identity(self):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.dependency_overrides[get_current_user_id] = lambda: 1

        with patch("app.routers.task_router.get_project_tasks") as get_project_tasks:
            with TestClient(app) as client:
                for path in (
                    "/api/2/projects/1/tasks",
                    "/api/2/projects/1/tasks/10",
                ):
                    with self.subTest(path=path):
                        response = client.get(path)
                        self.assertEqual(response.status_code, 403)
            get_project_tasks.assert_not_called()

    def test_status_route_rejects_a_user_id_that_differs_from_bearer_identity(self):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.dependency_overrides[get_current_user_id] = lambda: 1

        with TestClient(app) as client:
            response = client.patch(
                "/api/2/projects/1/tasks/10/status",
                json={
                    "expected_status": "in-review",
                    "status": "done",
                    "review": "Approved",
                },
            )

        self.assertEqual(response.status_code, 403)

    def test_legacy_edit_route_rejects_a_user_id_that_differs_from_bearer_identity(self):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.dependency_overrides[get_current_user_id] = lambda: 1

        with TestClient(app) as client:
            response = client.post(
                "/api/2/projects/1/tasks/10",
                json={"task": task_payload().model_dump()},
            )

        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
