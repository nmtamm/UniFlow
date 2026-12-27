"""Unit tests for review and rework route and persistence boundaries."""

import json
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.task import TaskError
from app.routers.task_router import router
from app.schemas.task import TaskResponse
from app.services.tasks.repository import TaskRepository
from app.utils.auth_token import get_current_user_id


MANAGER_ID = 1
MEMBER_ID = 2


def reviewed_task(status="done", review="Approved"):
    return TaskResponse(
        id=10,
        project_id=1,
        title="Review implementation",
        description="Submitted work",
        assigned_time="2026-12-01T00:00:00Z",
        due_date="2026-12-20T23:59:00+07:00",
        user_id=MEMBER_ID,
        status=status,
        personal=False,
        parent_task_id=None,
        sprint_id=None,
        purpose_id=None,
        resources=[],
        review=review,
    )


class ReviewAndReworkRouteTests(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.service.accept_task_service = AsyncMock(
            return_value=reviewed_task("to-do")
        )
        self.service.update_task_status_service = AsyncMock(
            return_value=reviewed_task("done")
        )
        self.service.create = AsyncMock(return_value=reviewed_task("to-do"))

        patcher = patch(
            "app.routers.task_router.TaskService", return_value=self.service
        )
        patcher.start()
        self.addCleanup(patcher.stop)

        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_current_user_id] = lambda: MANAGER_ID
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def test_accept_route_returns_assigned_task_status(self):
        self.app.dependency_overrides[get_current_user_id] = lambda: MEMBER_ID
        response = self.client.post(
            f"/api/{MEMBER_ID}/projects/1/tasks/10/accept"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "to-do")
        self.service.accept_task_service.assert_awaited_once_with(
            task_id=10, user_id=MEMBER_ID, project_id=1
        )

    def test_accept_route_preserves_task_error_status(self):
        self.service.accept_task_service.side_effect = TaskError(
            403, "Only the assignee can accept this task."
        )
        response = self.client.post(
            f"/api/{MANAGER_ID}/projects/1/tasks/10/accept"
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("assignee", response.json()["detail"])

    def test_status_route_accepts_manager_review(self):
        response = self.client.patch(
            f"/api/{MANAGER_ID}/projects/1/tasks/10/status",
            json={
                "expected_status": "in-review",
                "status": "done",
                "review": "Approved",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "done")
        self.assertEqual(response.json()["review"], "Approved")

    def test_status_route_preserves_400_403_and_409_task_errors(self):
        for status_code, detail in (
            (400, "Your review is required."),
            (403, "Only project managers can approve."),
            (409, "Task has open rework subtasks."),
        ):
            with self.subTest(status_code=status_code):
                self.service.update_task_status_service.side_effect = TaskError(
                    status_code, detail
                )
                response = self.client.patch(
                    f"/api/{MANAGER_ID}/projects/1/tasks/10/status",
                    json={
                        "expected_status": "in-review",
                        "status": "done",
                        "review": "Approved",
                    },
                )
                self.assertEqual(response.status_code, status_code)
                self.assertEqual(response.json()["detail"], detail)
        self.service.update_task_status_service.side_effect = None

    def test_status_route_rejects_mismatched_user_before_service(self):
        self.app.dependency_overrides[get_current_user_id] = lambda: MEMBER_ID
        response = self.client.patch(
            f"/api/{MANAGER_ID}/projects/1/tasks/10/status",
            json={
                "expected_status": "in-review",
                "status": "done",
                "review": "Approved",
            },
        )
        self.assertEqual(response.status_code, 403)
        self.service.update_task_status_service.assert_not_awaited()

    def test_rework_creation_forwards_parent_and_is_rework_flags(self):
        payload = {
            "title": "Fix review findings",
            "description": "Address the manager feedback.",
            "due_date": "2026-12-20T23:59:00+07:00",
            "user_id": MEMBER_ID,
            "personal": False,
            "is_rework": True,
            "parent_task_id": 10,
        }
        response = self.client.post(
            f"/api/{MANAGER_ID}/projects/1/tasks",
            data={"task": json.dumps(payload)},
        )
        self.assertEqual(response.status_code, 200)
        request = self.service.create.call_args.kwargs["request"]
        self.assertTrue(request.is_rework)
        self.assertEqual(request.parent_task_id, 10)

    def test_rework_schema_rejects_missing_parent_or_personal_rework(self):
        for payload in (
            {
                "description": "Address feedback.",
                "due_date": "2026-12-20T23:59:00+07:00",
                "user_id": MEMBER_ID,
                "is_rework": True,
            },
            {
                "title": "Private rework",
                "due_date": "2026-12-20T23:59:00+07:00",
                "user_id": MEMBER_ID,
                "personal": True,
                "is_rework": True,
                "parent_task_id": 10,
            },
        ):
            with self.subTest(payload=payload):
                response = self.client.post(
                    f"/api/{MANAGER_ID}/projects/1/tasks",
                    data={"task": json.dumps(payload)},
                )
                self.assertEqual(response.status_code, 422)
        self.service.create.assert_not_awaited()


class ReviewAndReworkRepositoryTests(unittest.TestCase):
    def test_completion_is_blocked_when_an_open_subtask_exists(self):
        connection = Mock()
        cursor = connection.cursor.return_value
        cursor.fetchone.side_effect = [(10,), (55,)]

        repository = TaskRepository(connection_factory=lambda: connection)
        updated = repository.update_task_status_atomic(
            10,
            expected_status="in-review",
            new_status="done",
            review="Approved",
        )

        self.assertFalse(updated)
        connection.rollback.assert_called_once_with()
        connection.commit.assert_not_called()
        statements = [call.args[0] for call in cursor.execute.call_args_list]
        self.assertFalse(any("[complete_time]" in sql for sql in statements))

    def test_completion_commit_persists_review_and_completion_time(self):
        connection = Mock()
        cursor = connection.cursor.return_value
        cursor.fetchone.side_effect = [(10,), None]
        cursor.rowcount = 1

        repository = TaskRepository(connection_factory=lambda: connection)
        updated = repository.update_task_status_atomic(
            10,
            expected_status="in-review",
            new_status="done",
            review="Approved",
        )

        self.assertTrue(updated)
        connection.commit.assert_called_once_with()
        update_sql = " ".join(
            call.args[0] for call in cursor.execute.call_args_list
        )
        self.assertIn("[review]", update_sql)
        self.assertIn("[complete_time] = GETUTCDATE()", update_sql)


if __name__ == "__main__":
    unittest.main()
