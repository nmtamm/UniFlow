"""Automated Unit Tests: Review & Rework Management (state transitions, RBAC, rework guardrails)."""

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.error.task import TaskError
from app.routers.task_router import router as task_router
from app.schemas.task import TaskCreate, TaskResponse, TaskStatusUpdateRequest, TaskUpdate
from app.services.tasks.service import TaskService
from app.utils.auth_token import get_current_user_id


def _task_response(
    *,
    task_id=10,
    status="in-review",
    personal=False,
    owner=2,
    project_id=1,
    parent_task_id=None,
    review=None,
):
    return TaskResponse(
        id=task_id,
        title="Implement Review Flow",
        description="Complete review and rework workflow",
        assigned_time="2026-12-01T00:00:00Z",
        due_date="2026-12-20T23:59:00+07:00",
        personal=personal,
        user_id=owner,
        project_id=project_id,
        sprint_id=None,
        purpose_id=None,
        resources=[],
        status=status,
        parent_task_id=parent_task_id,
        review=review,
    )


class ReviewAndReworkUnitTests(unittest.IsolatedAsyncioTestCase):
    """State Transition, Decision Table, RBAC & Rework Guardrail tests for TaskService."""

    def _build_service(self):
        backend = MagicMock()
        service = TaskService(backend=backend)
        service.database_services = MagicMock()
        service.external_services = MagicMock()
        return service, backend

    # --- 1. Task Acceptance (pending-accept -> to-do) ---

    async def test_accept_task_promotes_pending_accept_to_todo(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="pending-accept", owner=2)
        backend.update_task_status_atomic.return_value = True

        result = await service.accept_task_service(task_id=10, user_id=2, project_id=1)

        self.assertEqual(result.status, "to-do")
        backend.update_task_status_atomic.assert_called_once_with(
            10, expected_status="pending-accept", new_status="to-do"
        )

    async def test_accept_task_is_idempotent_when_already_todo(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="to-do", owner=2)

        result = await service.accept_task_service(task_id=10, user_id=2, project_id=1)

        self.assertEqual(result.status, "to-do")
        backend.update_task_status_atomic.assert_not_called()

    async def test_accept_task_rejects_non_assignee_with_403(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="pending-accept", owner=2)

        with self.assertRaises(TaskError) as ctx:
            await service.accept_task_service(task_id=10, user_id=99, project_id=1)

        self.assertEqual(ctx.exception.status_code, 403)
        backend.update_task_status_atomic.assert_not_called()

    async def test_accept_task_rejects_non_acceptable_statuses_with_409(self):
        for bad_status in ("on-going", "in-review", "done"):
            with self.subTest(status=bad_status):
                service, backend = self._build_service()
                backend.get_task_by_id.return_value = _task_response(status=bad_status, owner=2)

                with self.assertRaises(TaskError) as ctx:
                    await service.accept_task_service(task_id=10, user_id=2, project_id=1)

                self.assertEqual(ctx.exception.status_code, 409)

    async def test_accept_task_missing_returns_404(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = None

        with self.assertRaises(TaskError) as ctx:
            await service.accept_task_service(task_id=404, user_id=2, project_id=1)

        self.assertEqual(ctx.exception.status_code, 404)

    # --- 2. Sequential Status Transitions & Review Approval ---

    async def test_assignee_moves_todo_to_ongoing_and_ongoing_to_in_review(self):
        for current_status, next_status in (("to-do", "on-going"), ("on-going", "in-review")):
            with self.subTest(transition=f"{current_status}->{next_status}"):
                service, backend = self._build_service()
                backend.get_task_by_id.return_value = _task_response(status=current_status, owner=2)
                backend.update_task_status_atomic.return_value = True

                req = TaskStatusUpdateRequest(expected_status=current_status, status=next_status)
                res = await service.update_task_status_service(10, req, user_id=2, project_id=1)

                self.assertEqual(res.status, next_status)
                backend.update_task_status_atomic.assert_called_once_with(
                    10, current_status, next_status, None
                )

    async def test_non_assignee_cannot_move_official_task_to_ongoing_or_in_review(self):
        for current_status, next_status in (("to-do", "on-going"), ("on-going", "in-review")):
            with self.subTest(transition=f"{current_status}->{next_status}"):
                service, backend = self._build_service()
                backend.get_task_by_id.return_value = _task_response(status=current_status, owner=2)
                service.database_services.projects.get_role.return_value = "Manager"

                req = TaskStatusUpdateRequest(expected_status=current_status, status=next_status)
                with self.assertRaises(TaskError) as ctx:
                    await service.update_task_status_service(10, req, user_id=1, project_id=1)

                self.assertEqual(ctx.exception.status_code, 403)
                backend.update_task_status_atomic.assert_not_called()

    async def test_manager_approves_in_review_to_done_with_trimmed_review(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="in-review", owner=2)
        service.database_services.projects.get_role.return_value = "Manager"
        backend.update_task_status_atomic.return_value = True

        req = TaskStatusUpdateRequest(
            expected_status="in-review",
            status="done",
            review="   Approved with solid test coverage.   ",
        )
        res = await service.update_task_status_service(10, req, user_id=1, project_id=1)

        self.assertEqual(res.status, "done")
        self.assertEqual(res.review, "Approved with solid test coverage.")
        backend.update_task_status_atomic.assert_called_once_with(
            10, "in-review", "done", "Approved with solid test coverage."
        )

    async def test_manager_approve_requires_non_blank_review(self):
        for blank_review in (None, "", "   \t\n  "):
            with self.subTest(review=repr(blank_review)):
                service, backend = self._build_service()
                backend.get_task_by_id.return_value = _task_response(status="in-review", owner=2)
                service.database_services.projects.get_role.return_value = "Manager"

                req = TaskStatusUpdateRequest(
                    expected_status="in-review",
                    status="done",
                    review=blank_review,
                )
                with self.assertRaises(TaskError) as ctx:
                    await service.update_task_status_service(10, req, user_id=1, project_id=1)

                self.assertEqual(ctx.exception.status_code, 400)
                backend.update_task_status_atomic.assert_not_called()

    async def test_member_cannot_approve_project_task_to_done(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="in-review", owner=2)
        service.database_services.projects.get_role.return_value = "Member"

        req = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="Self approve"
        )
        with self.assertRaises(TaskError) as ctx:
            await service.update_task_status_service(10, req, user_id=2, project_id=1)

        self.assertEqual(ctx.exception.status_code, 403)
        backend.update_task_status_atomic.assert_not_called()

    async def test_invalid_state_transitions_and_optimistic_lock_conflicts_return_409(self):
        # 1. Stale expected_status
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="on-going", owner=2)
        req = TaskStatusUpdateRequest(expected_status="to-do", status="on-going")
        with self.assertRaises(TaskError) as ctx:
            await service.update_task_status_service(10, req, user_id=2, project_id=1)
        self.assertEqual(ctx.exception.status_code, 409)

        # 2. Skipping states or backward transitions
        for curr, nxt in (("to-do", "done"), ("to-do", "in-review"), ("in-review", "to-do"), ("done", "in-review")):
            with self.subTest(skip=f"{curr}->{nxt}"):
                service, backend = self._build_service()
                backend.get_task_by_id.return_value = _task_response(status=curr, owner=2)
                req = TaskStatusUpdateRequest(expected_status=curr, status=nxt, review="ok")
                with self.assertRaises(TaskError) as ctx:
                    await service.update_task_status_service(10, req, user_id=1, project_id=1)
                self.assertEqual(ctx.exception.status_code, 409)

        # 3. Atomic DB update returns False (blocked by open rework subtasks or race condition)
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="in-review", owner=2)
        service.database_services.projects.get_role.return_value = "Manager"
        backend.update_task_status_atomic.return_value = False
        req = TaskStatusUpdateRequest(
            expected_status="in-review", status="done", review="Looks good"
        )
        with self.assertRaises(TaskError) as ctx:
            await service.update_task_status_service(10, req, user_id=1, project_id=1)
        self.assertEqual(ctx.exception.status_code, 409)

    async def test_personal_task_owner_can_complete_without_review_but_other_user_cannot(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="in-review", personal=True, owner=2)
        backend.update_task_status_atomic.return_value = True

        req = TaskStatusUpdateRequest(expected_status="in-review", status="done", review=None)
        res = await service.update_task_status_service(10, req, user_id=2, project_id=1)
        self.assertEqual(res.status, "done")
        self.assertIsNone(res.review)

        backend.get_task_by_id.return_value = _task_response(status="in-review", personal=True, owner=2)
        with self.assertRaises(TaskError) as ctx:
            await service.update_task_status_service(10, req, user_id=1, project_id=1)
        self.assertEqual(ctx.exception.status_code, 403)

    # --- 3. Rework Creation & Edit/Delete Guardrails ---

    async def test_create_rework_task_requires_parent_task_id(self):
        # Schema-level validation rejects rework without parent_task_id
        with self.assertRaises(ValidationError):
            TaskCreate(
                title="Fix bugs",
                description="Address review feedback",
                due_date="2026-12-25T10:00:00Z",
                user_id=2,
                personal=False,
                is_rework=True,
                parent_task_id=None,
            )

        # Service-level guardrail also raises 409 if invoked directly without parent_task_id
        service, backend = self._build_service()
        service.database_services.projects.get_project.return_value = MagicMock(id=1)
        service.database_services.projects.get_project_members.return_value = [{"user_id": 2}]
        service.database_services.projects.get_role.return_value = "Manager"

        req = SimpleNamespace(
            user_id=2,
            personal=False,
            is_rework=True,
            parent_task_id=None,
            sprint_id=None,
            purpose_id=None,
        )
        with self.assertRaises(TaskError) as ctx:
            await service.create(project_id=1, request=req, actor_user_id=1)

        self.assertEqual(ctx.exception.status_code, 409)
        backend.create.assert_not_called()

    async def test_create_rework_task_rejects_non_manager(self):
        service, backend = self._build_service()
        service.database_services.projects.get_project.return_value = MagicMock(id=1)
        service.database_services.projects.get_project_members.return_value = [{"user_id": 2}]
        service.database_services.projects.get_role.return_value = "Member"

        req = TaskCreate(
            title="Rework by member",
            description="Not allowed",
            due_date="2026-12-25T10:00:00Z",
            user_id=2,
            personal=False,
            is_rework=True,
            parent_task_id=10,
        )
        with self.assertRaises(TaskError) as ctx:
            await service.create(project_id=1, request=req, actor_user_id=2)

        self.assertEqual(ctx.exception.status_code, 403)
        backend.create.assert_not_called()

    async def test_create_rework_task_succeeds_for_manager_with_parent(self):
        service, backend = self._build_service()
        service.database_services.projects.get_project.return_value = MagicMock(id=1)
        service.database_services.projects.get_project_members.return_value = [{"user_id": 2}]
        service.database_services.projects.get_role.return_value = "Manager"
        service.database_services.organization.get_project_sprints.return_value = []
        service.database_services.organization.get_project_purposes.return_value = []
        backend.create.return_value = 55
        backend.get_task_by_id.return_value = _task_response(
            task_id=55, status="to-do", owner=2, parent_task_id=10
        )

        req = TaskCreate(
            title="Rework API validation",
            description="Fix edge cases found in review",
            due_date="2026-12-25T10:00:00Z",
            user_id=2,
            personal=False,
            is_rework=True,
            parent_task_id=10,
        )
        created = await service.create(project_id=1, request=req, actor_user_id=1)

        self.assertEqual(created.id, 55)
        self.assertEqual(created.status, "to-do")
        self.assertEqual(created.parent_task_id, 10)
        backend.create.assert_called_once()

    async def test_edit_locked_statuses_in_review_and_done_return_409(self):
        for locked_status in ("in-review", "done"):
            with self.subTest(status=locked_status):
                service, backend = self._build_service()
                backend.task_context.return_value = {
                    "project_id": 1,
                    "status": locked_status,
                    "personal": False,
                    "user_id": 2,
                    "has_children": False,
                }
                service.database_services.projects.get_role.return_value = "Manager"

                with self.assertRaises(TaskError) as ctx:
                    await service.update(10, TaskUpdate(title="Sneaky edit"), user_id=1, project_id=1)

                self.assertEqual(ctx.exception.status_code, 409)
                backend.update.assert_not_called()

    async def test_delete_parent_task_with_rework_children_returns_409(self):
        service, backend = self._build_service()
        backend.get_task_by_id.return_value = _task_response(status="pending-accept", owner=2)
        backend.task_context.return_value = {
            "project_id": 1,
            "status": "pending-accept",
            "personal": False,
            "user_id": 2,
            "has_children": True,
        }
        service.database_services.projects.get_role.return_value = "Manager"

        with self.assertRaises(TaskError) as ctx:
            await service.delete_task(user_id=1, project_id=1, task_id=10)

        self.assertEqual(ctx.exception.status_code, 409)
        backend.delete_task.assert_not_called()


class ReviewRouterSecurityUnitTests(unittest.TestCase):
    def test_status_update_rejects_mismatched_bearer_user_id_with_403(self):
        app = FastAPI()
        app.include_router(task_router, prefix="/api")
        app.dependency_overrides[get_current_user_id] = lambda: 1

        with TestClient(app) as client:
            res = client.patch(
                "/api/2/projects/1/tasks/10/status",
                json={"expected_status": "in-review", "status": "done", "review": "Approved"},
            )
        self.assertEqual(res.status_code, 403)


if __name__ == "__main__":
    unittest.main()
