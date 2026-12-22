import unittest
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.task import TaskError
from app.routers.task_router import router as task_router
from app.schemas.task import TaskResponse, TaskStatusUpdateRequest
from app.services.tasks.repository import TaskRepository
from app.services.tasks.service import TaskService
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
        resources=[],
        status=status,
        parent_task_id=None,
        review=None,
    )


class TaskReviewServiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.service = TaskService(backend=TaskRepository())

    @patch(
        "app.services.tasks.repository.TaskRepository.update_task_status_atomic",
        return_value=True,
    )
    @patch("app.services.tasks.repository.TaskRepository.get_task_by_id")
    async def test_accept_task_promotes_pending_task(self, get_task, update_status):
        get_task.return_value = task_payload(status="pending-accept")

        result = await self.service.accept_task_service(10, user_id=2, project_id=1)

        self.assertEqual(result.status, "to-do")
        update_status.assert_called_once_with(
            10, expected_status="pending-accept", new_status="to-do"
        )

    @patch(
        "app.services.tasks.repository.TaskRepository.update_task_status_atomic",
        return_value=True,
    )
    @patch(
        "app.services.projects.repository.ProjectRepository.get_role",
        return_value="Manager",
    )
    @patch("app.services.tasks.repository.TaskRepository.get_task_by_id")
    async def test_manager_accept_saves_trimmed_review(self, get_task, get_role, atomic):
        get_task.return_value = task_payload()
        request = TaskStatusUpdateRequest(
            expected_status="in-review",
            status="done",
            review="  Looks complete.  ",
        )
        result = await self.service.update_task_status_service(
            10, request, user_id=1, project_id=1
        )
        self.assertEqual(result.review, "Looks complete.")
        atomic.assert_called_once_with(10, "in-review", "done", "Looks complete.")

    @patch("app.services.tasks.repository.TaskRepository.update_task_status_atomic")
    @patch(
        "app.services.projects.repository.ProjectRepository.get_role",
        return_value="Member",
    )
    @patch("app.services.tasks.repository.TaskRepository.get_task_by_id")
    async def test_non_manager_cannot_accept_project_task(
        self, get_task, get_role, atomic
    ):
        get_task.return_value = task_payload()
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="Approved"
        )
        with self.assertRaises(TaskError) as exc:
            await self.service.update_task_status_service(
                10, request, user_id=2, project_id=1
            )
        self.assertEqual(exc.exception.status_code, 403)
        atomic.assert_not_called()

    @patch("app.services.tasks.repository.TaskRepository.update_task_status_atomic")
    @patch(
        "app.services.projects.repository.ProjectRepository.get_role",
        return_value="Manager",
    )
    @patch("app.services.tasks.repository.TaskRepository.get_task_by_id")
    async def test_manager_accept_requires_nonempty_review(
        self, get_task, get_role, atomic
    ):
        get_task.return_value = task_payload()
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="   "
        )
        with self.assertRaises(TaskError) as exc:
            await self.service.update_task_status_service(
                10, request, user_id=1, project_id=1
            )
        self.assertEqual(exc.exception.status_code, 400)
        atomic.assert_not_called()

    @patch(
        "app.services.tasks.repository.TaskRepository.update_task_status_atomic",
        return_value=True,
    )
    @patch("app.services.tasks.repository.TaskRepository.get_task_by_id")
    async def test_personal_owner_can_complete_without_review(self, get_task, atomic):
        get_task.return_value = task_payload(personal=True)
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review=None
        )
        result = await self.service.update_task_status_service(
            10, request, user_id=2, project_id=1
        )
        self.assertIsNone(result.review)
        atomic.assert_called_once_with(10, "in-review", "done", None)

    @patch("app.services.tasks.repository.TaskRepository.update_task_status_atomic")
    @patch("app.services.tasks.repository.TaskRepository.get_task_by_id")
    async def test_other_user_cannot_complete_personal_task(self, get_task, atomic):
        get_task.return_value = task_payload(personal=True)
        request = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="done"
        )
        with self.assertRaises(TaskError) as exc:
            await self.service.update_task_status_service(
                10, request, user_id=1, project_id=1
            )
        self.assertEqual(exc.exception.status_code, 403)
        atomic.assert_not_called()


class TaskListingServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_get_tasks_uses_database_services_and_filters_status(self):
        task_backend = Mock()
        task_backend.get_tasks.return_value = [
            {
                "id": 10,
                "title": "Review implementation",
                "description": "Review the changes",
                "due_date": "2026-11-22",
                "status": "to-do",
            },
            {
                "id": 11,
                "title": "Other task",
                "description": "Different status",
                "due_date": "2026-11-23",
                "status": "done",
            },
        ]
        service = TaskService(backend=task_backend)
        service.database_services = Mock()
        service.database_services.auth.get_user_id_by_messaging_account.return_value = 2
        service.database_services.projects.get_project_id.return_value = 1

        result = await service.get_tasks("account", "server", status="to-do")

        self.assertEqual(
            result,
            "Your to-do tasks:\n10: Review implementation\nReview the changes\n"
            "Deadline: 2026-11-22",
        )
        service.database_services.auth.get_user_id_by_messaging_account.assert_called_once_with(
            "account", "server"
        )
        service.database_services.projects.get_project_id.assert_called_once_with("server")
        task_backend.get_tasks.assert_called_once_with(2, 1)


class TaskReviewRouterTests(unittest.TestCase):
    def test_task_reads_reject_a_user_id_that_differs_from_bearer_identity(self):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.dependency_overrides[get_current_user_id] = lambda: 1

        with patch(
            "app.services.tasks.repository.TaskRepository.get_project_tasks"
        ) as get_project_tasks:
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

    def test_legacy_edit_route_rejects_a_user_id_that_differs_from_bearer_identity(
        self,
    ):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.dependency_overrides[get_current_user_id] = lambda: 1

        with TestClient(app) as client:
            response = client.post(
                "/api/2/projects/1/tasks/10",
                json={"task": task_payload().model_dump(mode="json")},
            )

        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
