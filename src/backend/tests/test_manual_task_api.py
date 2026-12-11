"""Manual assignment REST tests with an isolated authorized-backend double."""

import copy
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.manual_task_router import get_manual_task_service, router
from app.schemas.manual_tasks import TaskCreate, TaskResponse
from app.services.tasks.repository import TaskError, TaskRepository
from app.services.tasks.service import TaskService
from app.utils.auth_token import get_current_user_id

MANAGER_ID = 1
ASSIGNEE_ID = 2
OUTSIDER_ID = 9


class ReworkCreationCursor:
    def __init__(self, database_utc_now=None):
        self.statements = []
        self.parameters = []
        self.result = None
        self.database_utc_now = database_utc_now or datetime.now(timezone.utc).replace(
            tzinfo=None
        )

    def execute(self, query, *params):
        statement = " ".join(query.split())
        self.statements.append(statement)
        self.parameters.append(params)
        if "FROM [Project] WHERE" in statement:
            self.result = (1,)
        elif "FROM [User] WHERE" in statement:
            self.result = (ASSIGNEE_ID,)
        elif "FROM [Task] WITH (UPDLOCK, HOLDLOCK) WHERE [id] = ?" in statement:
            self.result = (3, 1, "in-review", 0)
        elif "FROM [Project_Member]" in statement:
            self.result = ("Manager",)
        elif "WHERE [parent_task_id] = ? AND [status] <> 'done'" in statement:
            self.result = None
        elif "SELECT GETUTCDATE(), CAST(? AS DATETIME)" in statement:
            self.result = (self.database_utc_now, self.parameters[-1][0])
        elif "INSERT INTO [Task]" in statement:
            self.result = (10, self.database_utc_now)
        elif "UPDATE [Task] SET [status] = ?" in statement:
            self.result = (3,)
        else:
            raise AssertionError(f"Unexpected SQL in rework creation: {statement}")
        return self

    def fetchone(self):
        result, self.result = self.result, None
        return result


class ReworkCreationConnection:
    def __init__(self, database_utc_now=None):
        self.cursor_instance = ReworkCreationCursor(database_utc_now)
        self.committed = False

    def cursor(self):
        return self.cursor_instance

    def commit(self):
        self.committed = True

    def rollback(self):
        pass

    def close(self):
        pass


def task():
    return {
        "id": 10,
        "project_id": 1,
        "description": "Write manual assignment API tests.",
        "assigned_time": "2026-11-13T12:00:00Z",
        "due_date": "2026-11-16T23:59:00+07:00",
        "user_id": 2,
        "status": "pending-accept",
        "personal": False,
        "parent_task_id": None,
        "sprint_id": None,
        "purpose_id": None,
        "resources": [],
    }


class TaskApiTests(unittest.TestCase):
    def test_service_defaults_to_manual_task_repository(self):
        service = TaskService()

        self.assertIsInstance(service.backend, TaskRepository)

    def setUp(self):
        self.backend = Mock()
        self.backend.create.return_value = task()
        self.backend.update.return_value = task()
        self.backend.add_resource.return_value = {
            "id": 20,
            "task_id": 10,
            "link": "https://files.example.com/spec.pdf",
        }
        # The permission rules read these two; MANAGER_ID manages the project, and the
        # task is assigned to ASSIGNEE_ID.
        self.backend.task_context.return_value = {
            "project_id": 1,
            "status": "pending-accept",
            "personal": False,
            "user_id": ASSIGNEE_ID,
            "has_children": False,
        }
        self.backend.role_of.return_value = "Manager"
        self.service = TaskService(self.backend)
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_manual_task_service] = lambda: self.service
        self.app.dependency_overrides[get_current_user_id] = lambda: MANAGER_ID
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.body = {
            "description": "Write manual assignment API tests.",
            "due_date": "2026-11-16T23:59:00+07:00",
            "user_id": 2,
        }

    def as_user(self, user_id, operation):
        self.app.dependency_overrides[get_current_user_id] = lambda: user_id
        try:
            return operation()
        finally:
            self.app.dependency_overrides[get_current_user_id] = lambda: MANAGER_ID

    def create(self, body=None, user_id=MANAGER_ID):
        return self.as_user(
            user_id,
            lambda: self.client.post(
                "/api/projects/1/tasks", json=self.body if body is None else body
            ),
        )

    def patch(self, body, user_id=MANAGER_ID):
        return self.as_user(
            user_id,
            lambda: self.client.patch(f"/api/tasks/10?user_id={user_id}", json=body),
        )

    def add(self, body=None, user_id=MANAGER_ID):
        return self.as_user(
            user_id,
            lambda: self.client.post(
                f"/api/tasks/10/resources?user_id={user_id}",
                json=body or {"link": "https://files.example.com/spec.pdf"},
            ),
        )

    def remove(self, user_id=MANAGER_ID):
        return self.as_user(
            user_id,
            lambda: self.client.delete(f"/api/tasks/10/resources/20?user_id={user_id}"),
        )

    def delete_task(self, user_id=MANAGER_ID, project_id=1, task_id=10):
        return self.as_user(
            user_id,
            lambda: self.client.delete(
                f"/api/{user_id}/projects/{project_id}/tasks/{task_id}"
            ),
        )

    def given_task(self, **changes):
        self.backend.task_context.return_value = {
            **self.backend.task_context.return_value,
            **changes,
        }

    def test_create_returns_201_with_assigned_project_task(self):
        response = self.create()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["id"], 10)
        # An assigned task waits for the member to accept it before it reaches the board.
        self.assertEqual(response.json()["status"], "pending-accept")
        self.assertFalse(response.json()["personal"])
        project_id, request = self.backend.create.call_args.args
        self.assertEqual(project_id, 1)
        self.assertEqual(request.user_id, 2)
        self.assertEqual(request.resources, [])

    def test_personal_task_is_created_ready_to_work_on(self):
        self.backend.create.return_value = {
            **task(),
            "title": "Personal checklist",
            "user_id": MANAGER_ID,
            "status": "to-do",
            "personal": True,
        }
        response = self.create(
            {
                **self.body,
                "title": "Personal checklist",
                "user_id": MANAGER_ID,
                "personal": True,
            }
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "to-do")
        self.assertTrue(response.json()["personal"])
        self.assertTrue(self.backend.create.call_args.args[1].personal)

    def test_personal_task_must_be_owned_by_the_authenticated_creator(self):
        response = self.create(
            {
                **self.body,
                "title": "Personal checklist",
                "personal": True,
            }
        )
        self.assertEqual(response.status_code, 403)
        self.backend.create.assert_not_called()

    def test_rework_task_is_created_ready_in_todo(self):
        self.backend.create.return_value = {
            **task(),
            "status": "to-do",
            "personal": False,
            "parent_task_id": 3,
        }
        response = self.create(
            {**self.body, "personal": False, "is_rework": True, "parent_task_id": 3}
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "to-do")
        self.assertFalse(response.json()["personal"])
        self.assertTrue(self.backend.create.call_args.args[1].is_rework)

    def test_rework_validation_requires_parent_description_and_project_flag(self):
        for body in (
            {**self.body, "is_rework": True},
            {**self.body, "is_rework": True, "parent_task_id": 3, "description": "   "},
            {**self.body, "is_rework": True, "parent_task_id": 3, "personal": True},
        ):
            with self.subTest(body=body):
                self.assertEqual(self.create(body).status_code, 422)
        self.backend.create.assert_not_called()

    def test_rework_multipart_forwards_is_rework_and_parent(self):
        self.backend.create.return_value = {
            **task(),
            "status": "to-do",
            "personal": False,
            "parent_task_id": 3,
        }
        response = self.client.post(
            "/api/projects/1/tasks",
            data={
                "title": "Rework task",
                "description": "Fix the failing edge cases",
                "due_date": "2026-11-16T23:59:00+07:00",
                "user_id": "2",
                "personal": "false",
                "is_rework": "true",
                "parent_task_id": "3",
            },
            files=[("files", ("rework.txt", b"rework", "text/plain"))],
        )
        self.assertEqual(response.status_code, 201)
        request = self.backend.create.call_args.args[1]
        self.assertTrue(request.is_rework)
        self.assertEqual(request.parent_task_id, 3)
        self.assertEqual(
            self.backend.create.call_args.kwargs["actor_user_id"],
            1,
        )

    def test_rework_actor_comes_from_authenticated_identity(self):
        self.app.dependency_overrides[get_current_user_id] = lambda: OUTSIDER_ID
        self.backend.create.return_value = {
            **task(),
            "status": "to-do",
            "personal": False,
            "parent_task_id": 3,
        }
        response = self.client.post(
            "/api/projects/1/tasks?user_id=1",
            json={
                **self.body,
                "is_rework": True,
                "parent_task_id": 3,
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            self.backend.create.call_args.kwargs["actor_user_id"],
            OUTSIDER_ID,
        )

    def test_assigned_task_cannot_skip_the_acceptance_step(self):
        self.backend.create.return_value = {**task(), "status": "to-do"}
        self.assertEqual(self.create().status_code, 502)

    def test_create_passes_optional_relationships_and_initial_links(self):
        self.body.update(
            parent_task_id=3,
            sprint_id=4,
            purpose_id=5,
            resources=["https://files.example.com/spec.pdf?x=1&y=2#part"],
        )
        response = self.create()
        self.assertEqual(response.status_code, 201)
        request = self.backend.create.call_args.args[1]
        self.assertEqual(
            (request.parent_task_id, request.sprint_id, request.purpose_id), (3, 4, 5)
        )
        self.assertEqual(request.resources, self.body["resources"])

    def test_create_rejects_untrusted_server_fields(self):
        # title and personal are client input; the rest belong to the server or the actor context.
        for field, value in (
            ("manager_id", 1),
            ("actor_id", 1),
            ("role", "manager"),
            ("status", "done"),
            ("assigned_time", "2026-11-13"),
            ("project_id", 5),
        ):
            with self.subTest(field=field):
                self.assertEqual(
                    self.create({**self.body, field: value}).status_code, 422
                )
        self.backend.create.assert_not_called()

    def test_required_fields_and_strict_database_ids(self):
        for field in ("description", "due_date", "user_id"):
            body = copy.copy(self.body)
            del body[field]
            self.assertEqual(self.create(body).status_code, 422)
        for value in (None, 0, -1, True, "u_2", "2", 2.5, 2147483648):
            with self.subTest(user_id=value):
                self.assertEqual(
                    self.create({**self.body, "user_id": value}).status_code, 422
                )
        self.backend.create.assert_not_called()

    def test_description_cannot_be_empty_or_whitespace(self):
        for value in ("", " \n ", None, 123):
            self.assertEqual(
                self.create({**self.body, "description": value}).status_code, 422
            )

    def test_due_date_requires_valid_datetime_with_timezone(self):
        for value in (
            "2026-11-16",
            "2026-11-16T23:59:00",
            "tomorrow",
            "2026-02-30T12:00:00Z",
            None,
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    self.create({**self.body, "due_date": value}).status_code, 422
                )

    def test_resource_links_require_http_or_https(self):
        for value in (
            "spec.pdf",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "ftp://example.com/spec.pdf",
            " https://example.com",
            "https://example.com/a b",
            123,
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    self.create({**self.body, "resources": [value]}).status_code, 422
                )
                self.assertEqual(self.add({"link": value}).status_code, 422)
        self.backend.create.assert_not_called()
        self.backend.add_resource.assert_not_called()

    def test_path_ids_are_positive_sql_ints_for_every_endpoint(self):
        for value in ("0", "-1", "abc", "2147483648"):
            with self.subTest(value=value):
                self.assertEqual(
                    self.client.post(
                        f"/api/projects/{value}/tasks", json=self.body
                    ).status_code,
                    422,
                )
                self.assertEqual(
                    self.client.patch(
                        f"/api/tasks/{value}", json={"description": "New"}
                    ).status_code,
                    422,
                )
                self.assertEqual(
                    self.client.post(
                        f"/api/tasks/{value}/resources",
                        json={"link": "https://example.com"},
                    ).status_code,
                    422,
                )
                self.assertEqual(
                    self.client.delete(f"/api/tasks/10/resources/{value}").status_code,
                    422,
                )

    def test_patch_preserves_omitted_fields(self):
        response = self.patch({"description": "New description"})
        self.assertEqual(response.status_code, 200)
        task_id, request = self.backend.update.call_args.args
        self.assertEqual(task_id, 10)
        self.assertEqual(
            request.model_dump(exclude_unset=True), {"description": "New description"}
        )

    def test_patch_can_clear_nullable_relationships(self):
        response = self.patch(
            {"parent_task_id": None, "sprint_id": None, "purpose_id": None}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self.backend.update.call_args.args[1].model_dump(exclude_unset=True),
            {
                "parent_task_id": None,
                "sprint_id": None,
                "purpose_id": None,
            },
        )

    def test_patch_can_reassign_to_a_concrete_member(self):
        self.assertEqual(self.patch({"user_id": 3}).status_code, 200)
        self.assertEqual(self.backend.update.call_args.args[1].user_id, 3)

    def test_patch_rejects_empty_null_core_and_unknown_fields(self):
        for body in (
            {},
            {"due_date": None},
            {"user_id": None},
            {"description": " "},
            {"status": "done"},
            {"personal": True},
            {"resources": []},
            {"manager_id": 1},
        ):
            with self.subTest(body=body):
                self.assertEqual(self.patch(body).status_code, 422)
        self.backend.update.assert_not_called()
        self.assertEqual(self.patch({"description": None}).status_code, 400)
        self.backend.update.assert_not_called()

    def test_only_a_manager_can_edit_core_metadata(self):
        self.backend.role_of.return_value = "Member"
        response = self.patch({"description": "New"})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            response.json(), {"detail": "Only managers can modify core task details"}
        )
        self.backend.update.assert_not_called()

    def test_a_caller_outside_the_project_cannot_edit_core_metadata(self):
        self.backend.role_of.return_value = None
        self.assertEqual(
            self.patch({"description": "New"}, user_id=OUTSIDER_ID).status_code, 403
        )
        self.backend.update.assert_not_called()

    def test_manager_edits_sprint_and_purpose_of_a_task_in_progress(self):
        for current in ("pending-accept", "to-do", "on-going"):
            with self.subTest(status=current):
                self.given_task(status=current)
                response = self.patch({"sprint_id": 11, "purpose_id": 21})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    self.backend.update.call_args.args[1].model_dump(
                        exclude_unset=True
                    ),
                    {"sprint_id": 11, "purpose_id": 21},
                )

    def test_a_task_in_review_or_done_can_no_longer_be_edited(self):
        for current in ("in-review", "done"):
            with self.subTest(status=current):
                self.given_task(status=current)
                response = self.patch({"sprint_id": 11})
                self.assertEqual(response.status_code, 409)
                self.assertEqual(
                    response.json(),
                    {"detail": "A task in review or done can no longer be edited."},
                )
        self.backend.update.assert_not_called()

    def test_the_most_specific_refusal_wins(self):
        """404 before 403 before 409, so a caller learns the real reason."""
        self.backend.role_of.return_value = "Member"
        self.given_task(status="done")
        # Not a manager and the task is closed: the permission answer is the useful one.
        self.assertEqual(self.patch({"sprint_id": 11}).status_code, 403)
        self.backend.role_of.return_value = "Manager"
        self.assertEqual(self.patch({"sprint_id": 11}).status_code, 409)
        # A body that cannot be parsed never reaches either check.
        self.backend.task_context.return_value = None
        self.assertEqual(self.patch({"status": "done"}).status_code, 422)
        self.assertEqual(self.patch({"sprint_id": 11}).status_code, 404)

    def test_editing_a_task_that_is_gone_reports_404(self):
        self.backend.task_context.return_value = None
        self.assertEqual(self.patch({"description": "New"}).status_code, 404)
        self.backend.update.assert_not_called()

    def test_resources_are_listed_with_the_id_needed_to_remove_them(self):
        self.backend.list_resources.return_value = [
            {"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"},
        ]
        response = self.client.get(f"/api/tasks/10/resources?user_id={MANAGER_ID}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [
                {"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"},
            ],
        )

    def test_reading_resources_stays_open_after_review(self):
        self.backend.list_resources.return_value = []
        self.given_task(status="done")
        self.assertEqual(
            self.as_user(
                ASSIGNEE_ID,
                lambda: self.client.get(
                    f"/api/tasks/10/resources?user_id={ASSIGNEE_ID}"
                ),
            ).status_code,
            200,
        )

    def test_someone_outside_the_project_cannot_read_resources(self):
        self.backend.role_of.return_value = None
        response = self.as_user(
            OUTSIDER_ID,
            lambda: self.client.get(f"/api/tasks/10/resources?user_id={OUTSIDER_ID}"),
        )
        self.assertEqual(response.status_code, 403)
        self.backend.list_resources.assert_not_called()

    def test_the_assignee_may_change_resources_without_being_a_manager(self):
        self.backend.role_of.return_value = "Member"
        self.assertEqual(self.add(user_id=ASSIGNEE_ID).status_code, 201)
        self.assertEqual(self.remove(user_id=ASSIGNEE_ID).status_code, 204)

    def test_someone_who_is_neither_assignee_nor_manager_cannot_change_resources(self):
        self.backend.role_of.return_value = "Member"
        for response in (
            self.add(user_id=OUTSIDER_ID),
            self.remove(user_id=OUTSIDER_ID),
        ):
            self.assertEqual(response.status_code, 403)
            self.assertEqual(
                response.json(),
                {
                    "detail": "Only the assigned member or a project manager can change resources",
                },
            )
        self.backend.add_resource.assert_not_called()
        self.backend.remove_resource.assert_not_called()

    def test_resources_are_frozen_once_the_task_is_in_review_or_done(self):
        for current in ("in-review", "done"):
            with self.subTest(status=current):
                self.given_task(status=current)
                self.assertEqual(self.add(user_id=ASSIGNEE_ID).status_code, 409)
                self.assertEqual(self.remove(user_id=ASSIGNEE_ID).status_code, 409)
        self.backend.add_resource.assert_not_called()
        self.backend.remove_resource.assert_not_called()

    def test_a_personal_task_stays_private_to_its_owner(self):
        """A project manager has no reach into a member's personal task."""
        self.given_task(personal=True, status="to-do")
        self.backend.role_of.return_value = "Manager"
        self.assertEqual(self.add(user_id=MANAGER_ID).status_code, 403)
        self.assertEqual(self.remove(user_id=MANAGER_ID).status_code, 403)
        self.assertEqual(
            self.client.get(
                f"/api/tasks/10/resources?user_id={MANAGER_ID}"
            ).status_code,
            403,
        )
        self.backend.add_resource.assert_not_called()
        self.backend.remove_resource.assert_not_called()
        self.backend.list_resources.assert_not_called()

    def test_its_owner_still_manages_a_personal_task_resources(self):
        self.given_task(personal=True, status="to-do")
        self.backend.list_resources.return_value = []
        self.backend.role_of.return_value = None
        self.assertEqual(self.add(user_id=ASSIGNEE_ID).status_code, 201)
        self.assertEqual(self.remove(user_id=ASSIGNEE_ID).status_code, 204)
        self.assertEqual(
            self.as_user(
                ASSIGNEE_ID,
                lambda: self.client.get(
                    f"/api/tasks/10/resources?user_id={ASSIGNEE_ID}"
                ),
            ).status_code,
            200,
        )

    def test_personal_task_owner_can_patch_it_through_the_unified_route(self):
        self.given_task(personal=True, status="to-do")
        self.backend.update.return_value = {
            **task(),
            "title": "Updated personal task",
            "user_id": ASSIGNEE_ID,
            "personal": True,
            "status": "to-do",
        }
        response = self.patch({"title": "Updated personal task"}, user_id=ASSIGNEE_ID)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["title"], "Updated personal task")
        self.backend.update.assert_called_once()

    def test_personal_task_owner_can_clear_its_optional_description(self):
        self.given_task(personal=True, status="to-do")
        self.backend.update.return_value = {
            **task(),
            "user_id": ASSIGNEE_ID,
            "personal": True,
            "status": "to-do",
            "description": None,
        }
        response = self.patch({"description": None}, user_id=ASSIGNEE_ID)
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["description"])

    def test_a_non_owner_cannot_patch_a_personal_task(self):
        self.given_task(personal=True, status="to-do")
        response = self.patch({"title": "Changed"}, user_id=MANAGER_ID)
        self.assertEqual(response.status_code, 403)
        self.backend.update.assert_not_called()

    def test_manager_deletes_a_task_still_waiting_for_acceptance(self):
        response = self.delete_task()
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.backend.delete_task.assert_called_once_with(10, 1)

    def test_only_a_manager_of_that_project_can_delete_a_pending_task(self):
        self.backend.role_of.return_value = "Member"
        self.assertEqual(self.delete_task(user_id=ASSIGNEE_ID).status_code, 403)
        self.backend.delete_task.assert_not_called()

    def test_an_accepted_task_cannot_be_deleted(self):
        for current in ("to-do", "on-going", "in-review", "done"):
            with self.subTest(status=current):
                self.given_task(status=current)
                response = self.delete_task()
                self.assertEqual(response.status_code, 409)
                self.assertEqual(
                    response.json(),
                    {
                        "detail": "Only a task still waiting for acceptance can be deleted.",
                    },
                )
        self.backend.delete_task.assert_not_called()

    def test_personal_task_owner_can_delete_it_through_the_unified_route(self):
        self.given_task(personal=True)
        response = self.delete_task(user_id=ASSIGNEE_ID)
        self.assertEqual(response.status_code, 204)
        self.backend.delete_personal_task.assert_called_once_with(10, 1, ASSIGNEE_ID)

    def test_a_non_owner_cannot_delete_a_personal_task(self):
        self.given_task(personal=True)
        self.assertEqual(self.delete_task().status_code, 403)
        self.backend.delete_personal_task.assert_not_called()

    def test_a_task_with_rework_children_cannot_be_deleted(self):
        self.given_task(has_children=True)
        response = self.delete_task()
        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(), {"detail": "Delete the rework tasks of this task first."}
        )
        self.backend.delete_task.assert_not_called()

    def test_deleting_a_task_of_another_project_reports_404(self):
        response = self.delete_task(project_id=2)
        self.assertEqual(response.status_code, 404)
        self.backend.delete_task.assert_not_called()

    def test_deleting_a_task_that_is_gone_reports_404(self):
        self.backend.task_context.return_value = None
        self.assertEqual(self.delete_task().status_code, 404)
        self.backend.delete_task.assert_not_called()

    def test_add_resource_returns_201_with_association(self):
        response = self.add()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json(), self.backend.add_resource.return_value)
        self.assertEqual(self.backend.add_resource.call_args.args[0], 10)

    def test_remove_resource_returns_empty_204(self):
        response = self.remove()
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.backend.remove_resource.assert_called_once_with(10, 20)

    def test_wrong_task_resource_fails_without_empty_success(self):
        self.backend.remove_resource.side_effect = TaskError(
            404, "Resource not found for this task."
        )
        response = self.remove()
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(), {"detail": "Resource not found for this task."}
        )

    def test_known_failures_propagate_on_every_route(self):
        operations = (
            (self.create, self.backend.create),
            (lambda: self.patch({"description": "New"}), self.backend.update),
            (self.add, self.backend.add_resource),
            (self.remove, self.backend.remove_resource),
            (self.delete_task, self.backend.delete_task),
        )
        for operation, method in operations:
            for code in (400, 401, 403, 404, 409, 422, 503):
                with self.subTest(method=method, code=code):
                    method.side_effect = TaskError(code, "Safe failure")
                    response = operation()
                    self.assertEqual(response.status_code, code)
                    self.assertEqual(response.json(), {"detail": "Safe failure"})
            method.side_effect = None

    def test_invalid_creation_response_cannot_report_success(self):
        for changes in (
            {"id": 0},
            {"project_id": 2},
            {"user_id": 3},
            {"status": "done"},
            {"personal": True},
            {"description": " "},
            {"parent_task_id": 10},
            {"due_date": "2026-11-12T00:00:00Z"},
            {"assigned_time": "2026-11-13T12:00:00"},
            {"resources": [{"id": 20, "task_id": 99, "link": "https://example.com"}]},
        ):
            with self.subTest(changes=changes):
                self.backend.create.return_value = {**task(), **changes}
                self.assertEqual(self.create().status_code, 502)

    def test_invalid_update_and_resource_results_return_502(self):
        self.backend.update.return_value = {**task(), "id": 99}
        self.assertEqual(self.patch({"description": "New"}).status_code, 502)
        self.backend.add_resource.return_value["task_id"] = 99
        self.assertEqual(self.add().status_code, 502)
        self.backend.add_resource.return_value = None
        self.assertEqual(self.add().status_code, 502)

    def test_unexpected_failure_hides_internal_details(self):
        self.backend.create.side_effect = RuntimeError("private database password")
        with self.assertLogs("app.routers.manual_task_router", level="ERROR"):
            response = self.create()
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("private database password", response.text)

    def test_accepts_typed_backend_result(self):
        self.backend.create.return_value = TaskResponse.model_validate(task())
        self.assertEqual(self.create().status_code, 201)

    def test_openapi_documents_every_route_and_empty_delete_responses(self):
        paths = self.client.get("/openapi.json").json()["paths"]
        self.assertIn(
            "201", paths["/api/projects/{project_id}/tasks"]["post"]["responses"]
        )
        self.assertIn("patch", paths["/api/tasks/{task_id}"])
        self.assertIn(
            "201", paths["/api/tasks/{task_id}/resources"]["post"]["responses"]
        )
        for path in (
            "/api/tasks/{task_id}/resources/{resource_id}",
            "/api/{user_id}/projects/{project_id}/tasks/{task_id}",
        ):
            with self.subTest(path=path):
                delete = paths[path]["delete"]
                self.assertNotIn("content", delete["responses"]["204"])


class TaskRepositoryReworkTests(unittest.TestCase):
    def test_same_day_end_of_day_deadline_is_compared_and_stored_in_utc(self):
        assigned_time = datetime(2030, 3, 10, 10, 0)
        connection = ReworkCreationConnection(assigned_time)
        backend = TaskRepository(connection_factory=lambda: connection)
        due_date = datetime(2030, 3, 10, 23, 59, tzinfo=timezone(timedelta(hours=7)))
        request = TaskCreate(
            description="Address the manager's review.",
            due_date=due_date,
            user_id=ASSIGNEE_ID,
            is_rework=True,
            parent_task_id=3,
        )

        result = backend.create(1, request, actor_user_id=MANAGER_ID)

        cursor = connection.cursor_instance
        deadline_check = cursor.statements.index(
            "SELECT GETUTCDATE(), CAST(? AS DATETIME)"
        )
        insert = next(
            i
            for i, statement in enumerate(cursor.statements)
            if "INSERT INTO [Task]" in statement
        )
        self.assertEqual(
            cursor.statements[insert].count("?"),
            len(cursor.parameters[insert]),
        )
        self.assertEqual(
            cursor.parameters[deadline_check], (datetime(2030, 3, 10, 16, 59),)
        )
        self.assertEqual(cursor.parameters[insert][2], assigned_time)
        self.assertEqual(cursor.parameters[insert][3], datetime(2030, 3, 10, 16, 59))
        self.assertEqual(result["status"], "to-do")

    def test_creating_rework_marks_parent_rework_requested_in_same_transaction(self):
        connection = ReworkCreationConnection()
        backend = TaskRepository(connection_factory=lambda: connection)
        request = TaskCreate(
            description="Address the manager's review.",
            due_date=datetime.now(timezone.utc) + timedelta(days=2),
            user_id=ASSIGNEE_ID,
            is_rework=True,
            parent_task_id=3,
        )

        result = backend.create(1, request, actor_user_id=MANAGER_ID)

        sql = connection.cursor_instance.statements
        child_insert = next(
            i for i, statement in enumerate(sql) if "INSERT INTO [Task]" in statement
        )
        parent_transition = next(
            i
            for i, statement in enumerate(sql)
            if "UPDATE [Task] SET [status] = ?" in statement
        )
        self.assertLess(child_insert, parent_transition)
        self.assertEqual(
            connection.cursor_instance.parameters[parent_transition],
            ("rework-requested", 3, "in-review"),
        )
        self.assertEqual(result["status"], "to-do")
        self.assertTrue(connection.committed)


if __name__ == "__main__":
    unittest.main()
