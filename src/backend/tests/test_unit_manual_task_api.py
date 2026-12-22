"""Manual assignment REST, schema, service, and repository tests."""

import copy
import json
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, call, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.error.task import TaskError
from app.routers.task_router import router
from app.schemas.task import (
    ResourceCreate,
    TaskCreate,
    TaskResource,
    TaskResponse,
    TaskUpdate,
)
from app.services.tasks.repository import TaskRepository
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
        if "SELECT GETUTCDATE(), CAST(? AS DATETIME)" in statement:
            self.result = (self.database_utc_now, self.parameters[-1][0])
        elif "INSERT INTO [Task]" in statement:
            self.result = (10,)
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


def task_dict(**overrides):
    data = {
        "id": 10,
        "project_id": 1,
        "title": "Write manual assignment API tests.",
        "description": "Write manual assignment API tests.",
        "assigned_time": "2026-11-13T12:00:00Z",
        "due_date": "2026-11-16T23:59:00+07:00",
        "user_id": ASSIGNEE_ID,
        "status": "pending-accept",
        "personal": False,
        "parent_task_id": None,
        "sprint_id": None,
        "purpose_id": None,
        "resources": [],
        "review": None,
    }
    data.update(overrides)
    return data


class ManualTaskRouterTests(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.service.create = AsyncMock(return_value=task_dict())
        self.service.update = AsyncMock(return_value=task_dict())
        self.service.list_resources = AsyncMock(
            return_value=[
                {"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"}
            ]
        )
        self.service.add_resource = AsyncMock(
            return_value={
                "id": 20,
                "task_id": 10,
                "link": "https://files.example.com/spec.pdf",
            }
        )
        self.service.add_resource_files = AsyncMock(return_value=[])
        self.service.remove_resource = AsyncMock(return_value=None)
        self.service.delete_task = AsyncMock(return_value=None)

        patcher = patch("app.routers.task_router.TaskService", return_value=self.service)
        patcher.start()
        self.addCleanup(patcher.stop)

        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_current_user_id] = lambda: MANAGER_ID
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

        self.body = {
            "description": "Write manual assignment API tests.",
            "due_date": "2026-11-16T23:59:00+07:00",
            "user_id": ASSIGNEE_ID,
        }

    def as_user(self, user_id, operation):
        self.app.dependency_overrides[get_current_user_id] = lambda: user_id
        try:
            return operation()
        finally:
            self.app.dependency_overrides[get_current_user_id] = lambda: MANAGER_ID

    def test_create_manual_task_parses_multipart_and_forwards_files(self):
        response = self.client.post(
            f"/api/{MANAGER_ID}/projects/1/tasks",
            data={"task": json.dumps({**self.body, "is_rework": True, "parent_task_id": 3})},
            files=[("files", ("rework.txt", b"rework", "text/plain"))],
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], 10)
        kwargs = self.service.create.call_args.kwargs
        self.assertEqual(kwargs["project_id"], 1)
        self.assertEqual(kwargs["actor_user_id"], MANAGER_ID)
        self.assertTrue(kwargs["request"].is_rework)
        self.assertEqual(kwargs["request"].parent_task_id, 3)
        self.assertEqual([f.filename for f in kwargs["files"]], ["rework.txt"])

    def test_create_manual_task_rejects_invalid_task_json_with_422(self):
        response = self.client.post(
            f"/api/{MANAGER_ID}/projects/1/tasks",
            data={"task": json.dumps({"description": " ", "due_date": "invalid", "user_id": 2})},
        )
        self.assertEqual(response.status_code, 422)
        self.service.create.assert_not_awaited()

    def test_create_manual_task_hides_unexpected_errors_as_500(self):
        self.service.create.side_effect = RuntimeError("private database password")
        with self.assertLogs("app.routers.task_router", level="ERROR"):
            response = self.client.post(
                f"/api/{MANAGER_ID}/projects/1/tasks",
                data={"task": json.dumps(self.body)},
            )
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("private database password", response.text)

    def test_patch_metadata_enforces_authenticated_user_and_forwards_update(self):
        forged = self.as_user(
            OUTSIDER_ID,
            lambda: self.client.patch(
                f"/api/{MANAGER_ID}/projects/1/tasks/10",
                json={"description": "New description"},
            ),
        )
        self.assertEqual(forged.status_code, 403)
        self.service.update.assert_not_awaited()

        ok = self.client.patch(
            f"/api/{MANAGER_ID}/projects/1/tasks/10",
            json={"description": "New description"},
        )
        self.assertEqual(ok.status_code, 200)
        task_id, request, user_id, project_id = self.service.update.call_args.args
        self.assertEqual((task_id, user_id, project_id), (10, MANAGER_ID, 1))
        self.assertEqual(
            request.model_dump(exclude_unset=True), {"description": "New description"}
        )

    def test_resource_and_delete_routes_enforce_user_and_return_expected_status(self):
        listed = self.client.get(f"/api/{MANAGER_ID}/projects/1/tasks/10/resources")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.json()[0]["id"], 20)

        added = self.client.post(
            f"/api/{MANAGER_ID}/projects/1/tasks/10/resources",
            json={"link": "https://files.example.com/spec.pdf"},
        )
        self.assertEqual(added.status_code, 201)

        removed = self.client.delete(
            f"/api/{MANAGER_ID}/projects/1/tasks/10/resources/20"
        )
        self.assertEqual(removed.status_code, 204)
        self.assertEqual(removed.content, b"")
        self.service.remove_resource.assert_awaited_once_with(10, 20, MANAGER_ID, 1)

        deleted = self.client.delete(f"/api/{MANAGER_ID}/projects/1/tasks/10")
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(deleted.content, b"")
        self.service.delete_task.assert_awaited_once_with(MANAGER_ID, 1, 10)

        forged = self.as_user(
            OUTSIDER_ID,
            lambda: self.client.delete(f"/api/{MANAGER_ID}/projects/1/tasks/10"),
        )
        self.assertEqual(forged.status_code, 403)


class ManualTaskSchemaTests(unittest.TestCase):
    def setUp(self):
        self.body = {
            "description": "Write manual assignment API tests.",
            "due_date": "2026-11-16T23:59:00+07:00",
            "user_id": ASSIGNEE_ID,
        }

    def test_personal_and_official_creation_accept_boundary_title_lengths(self):
        personal = TaskCreate.model_validate(
            {
                "title": "T" * 100,
                "due_date": "2026-11-16T23:59:00+07:00",
                "user_id": ASSIGNEE_ID,
                "personal": True,
            }
        )
        official = TaskCreate.model_validate(
            {
                **self.body,
                "title": "O" * 100,
            }
        )
        self.assertEqual(len(personal.title), 100)
        self.assertEqual(len(official.title), 100)

        with self.assertRaises(ValidationError):
            TaskCreate.model_validate(
                {
                    "title": "T" * 101,
                    "due_date": "2026-11-16T23:59:00+07:00",
                    "user_id": ASSIGNEE_ID,
                    "personal": True,
                }
            )

    def test_task_create_validates_rework_personal_and_server_fields(self):
        for invalid in (
            {**self.body, "is_rework": True},
            {**self.body, "is_rework": True, "parent_task_id": 3, "description": "   "},
            {**self.body, "is_rework": True, "parent_task_id": 3, "personal": True},
            {**self.body, "personal": True},
            {**self.body, "manager_id": 1},
            {**self.body, "status": "done"},
            {**self.body, "project_id": 5},
            {**self.body, "due_date": "2026-11-16T23:59:00"},
            {**self.body, "resources": ["https://example.com/a b"]},
            {**self.body, "resources": [" https://example.com"]},
        ):
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValidationError):
                    TaskCreate.model_validate(invalid)

        # Backblaze object keys (non-whitespace) and valid HTTP(S) links are accepted.
        valid = TaskCreate.model_validate(
            {
                **self.body,
                "resources": [
                    "tasks/9f2c_spec.pdf",
                    "https://files.example.com/spec.pdf?x=1#part",
                ],
            }
        )
        self.assertEqual(len(valid.resources), 2)

    def test_task_update_rejects_empty_and_null_core_fields(self):
        for invalid in (
            {},
            {"title": None},
            {"due_date": None},
            {"user_id": None},
            {"description": " "},
            {"status": "done"},
            {"personal": True},
            {"resources": []},
            {"manager_id": 1},
        ):
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValidationError):
                    TaskUpdate.model_validate(invalid)

        cleared = TaskUpdate.model_validate(
            {"description": None, "parent_task_id": None, "sprint_id": None, "purpose_id": None}
        )
        self.assertIn("description", cleared.model_fields_set)
        self.assertIsNone(cleared.description)

    def test_task_response_enforces_invariants(self):
        for changes in (
            {"description": " "},
            {"parent_task_id": 10},
            {"due_date": "2026-11-12T00:00:00Z"},
            {"resources": [{"id": 20, "task_id": 99, "link": "https://example.com"}]},
        ):
            with self.subTest(changes=changes):
                with self.assertRaises(ValidationError):
                    TaskResponse.model_validate({**task_dict(), **changes})

        with self.assertRaises(ValidationError):
            ResourceCreate.model_validate({"link": "https://example.com/a b"})


class ManualTaskServiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.create.return_value = 10
        self.backend.get_task_by_id.return_value = TaskResponse.model_validate(
            task_dict()
        )
        self.backend.task_context.return_value = {
            "project_id": 1,
            "status": "pending-accept",
            "personal": False,
            "user_id": ASSIGNEE_ID,
            "has_children": False,
        }
        self.service = TaskService(backend=self.backend)
        self.service.database_services = Mock()
        self.service.database_services.projects.get_project.return_value = SimpleNamespace(
            id=1
        )
        self.service.database_services.projects.get_project_members.return_value = [
            {"user_id": MANAGER_ID},
            {"user_id": ASSIGNEE_ID},
        ]
        self.service.database_services.projects.get_role.return_value = "Manager"
        self.service.database_services.organization.get_project_sprints.return_value = [
            SimpleNamespace(id=4)
        ]
        self.service.database_services.organization.get_project_purposes.return_value = [
            SimpleNamespace(id=5)
        ]
        self.service.external_services = Mock()
        self.service.external_services.backblaze.get_backblaze_url.side_effect = (
            lambda key: f"https://signed.example/{key}"
        )

    def test_service_defaults_to_task_repository(self):
        service = TaskService()
        self.assertIsInstance(service.backend, TaskRepository)

    async def test_create_checks_membership_manager_and_relationships(self):
        request = TaskCreate(
            description="Write tests",
            due_date="2026-11-16T23:59:00+07:00",
            user_id=ASSIGNEE_ID,
            sprint_id=4,
            purpose_id=5,
        )
        created = await self.service.create(1, request, actor_user_id=MANAGER_ID)
        self.assertEqual(created.id, 10)
        self.backend.create.assert_called_once_with(
            1, request, actor_user_id=MANAGER_ID
        )

        personal = TaskCreate(
            title="Plan review",
            description="Prepare the personal review checklist.",
            due_date="2026-11-16T23:59:00+07:00",
            user_id=ASSIGNEE_ID,
            personal=True,
        )
        personal_created = await self.service.create(
            1, personal, actor_user_id=ASSIGNEE_ID
        )
        self.assertEqual(personal_created.id, 10)
        self.backend.create.assert_has_calls(
            [
                call(1, request, actor_user_id=MANAGER_ID),
                call(1, personal, actor_user_id=ASSIGNEE_ID),
            ]
        )

        self.service.database_services.projects.get_project.return_value = None
        with self.assertRaises(TaskError) as missing_project:
            await self.service.create(1, request, actor_user_id=MANAGER_ID)
        self.assertEqual(missing_project.exception.status_code, 404)

        self.service.database_services.projects.get_project.return_value = SimpleNamespace(
            id=1
        )
        unknown_assignee = TaskCreate(
            description="Assign to a project outsider.",
            due_date="2026-11-16T23:59:00+07:00",
            user_id=OUTSIDER_ID,
        )
        with self.assertRaises(TaskError) as unknown_member:
            await self.service.create(1, unknown_assignee, actor_user_id=MANAGER_ID)
        self.assertEqual(unknown_member.exception.status_code, 403)

        bad_sprint = TaskCreate(
            description="Invalid sprint relationship.",
            due_date="2026-11-16T23:59:00+07:00",
            user_id=ASSIGNEE_ID,
            sprint_id=999,
        )
        with self.assertRaises(TaskError) as invalid_sprint:
            await self.service.create(1, bad_sprint, actor_user_id=MANAGER_ID)
        self.assertEqual(invalid_sprint.exception.status_code, 400)

        bad_purpose = TaskCreate(
            description="Invalid purpose relationship.",
            due_date="2026-11-16T23:59:00+07:00",
            user_id=ASSIGNEE_ID,
            purpose_id=999,
        )
        with self.assertRaises(TaskError) as invalid_purpose:
            await self.service.create(1, bad_purpose, actor_user_id=MANAGER_ID)
        self.assertEqual(invalid_purpose.exception.status_code, 400)

        # Personal task cannot be created for someone else
        personal_for_other = TaskCreate(
            title="Private",
            due_date="2026-11-16T23:59:00+07:00",
            user_id=ASSIGNEE_ID,
            personal=True,
        )
        with self.assertRaises(TaskError) as exc:
            await self.service.create(1, personal_for_other, actor_user_id=MANAGER_ID)
        self.assertEqual(exc.exception.status_code, 403)

        # Non-manager cannot assign project task
        self.service.database_services.projects.get_role.return_value = "Member"
        with self.assertRaises(TaskError) as exc2:
            await self.service.create(1, request, actor_user_id=ASSIGNEE_ID)
        self.assertEqual(exc2.exception.status_code, 403)

    async def test_update_enforces_role_status_and_personal_rules(self):
        # 403 when non-manager tries to edit official task
        self.service.database_services.projects.get_role.return_value = "Member"
        with self.assertRaises(TaskError) as exc:
            await self.service.update(
                10, TaskUpdate(description="New"), user_id=ASSIGNEE_ID, project_id=1
            )
        self.assertEqual(exc.exception.status_code, 403)

        # 409 when task is in-review or done
        self.service.database_services.projects.get_role.return_value = "Manager"
        for locked in ("in-review", "done"):
            self.backend.task_context.return_value["status"] = locked
            with self.assertRaises(TaskError) as locked_exc:
                await self.service.update(
                    10, TaskUpdate(sprint_id=4), user_id=MANAGER_ID, project_id=1
                )
            self.assertEqual(locked_exc.exception.status_code, 409)

        # Official task cannot clear description
        self.backend.task_context.return_value["status"] = "to-do"
        with self.assertRaises(TaskError) as desc_exc:
            await self.service.update(
                10, TaskUpdate(description=None), user_id=MANAGER_ID, project_id=1
            )
        self.assertEqual(desc_exc.exception.status_code, 400)

        # Personal task owner can clear description; non-owner cannot edit
        self.backend.task_context.return_value["personal"] = True
        with self.assertRaises(TaskError) as priv_exc:
            await self.service.update(
                10, TaskUpdate(title="Changed"), user_id=MANAGER_ID, project_id=1
            )
        self.assertEqual(priv_exc.exception.status_code, 403)

        await self.service.update(
            10, TaskUpdate(description=None), user_id=ASSIGNEE_ID, project_id=1
        )
        self.backend.update.assert_called_once()

    async def test_list_resources_signs_keys_and_enforces_privacy(self):
        self.backend.list_resources.return_value = [
            TaskResource(id=1, task_id=10, link="tasks/abc_spec.pdf"),
            TaskResource(id=2, task_id=10, link="https://example.com/doc"),
        ]
        resources = await self.service.list_resources(10, ASSIGNEE_ID, 1)
        self.assertEqual(
            [r.link for r in resources],
            ["https://signed.example/tasks/abc_spec.pdf", "https://example.com/doc"],
        )

        self.backend.task_context.return_value["personal"] = True
        with self.assertRaises(TaskError) as exc:
            await self.service.list_resources(10, MANAGER_ID, 1)
        self.assertEqual(exc.exception.status_code, 403)

    async def test_delete_task_enforces_pending_status_children_and_personal_owner(self):
        await self.service.delete_task(MANAGER_ID, 1, 10)
        self.backend.delete_task.assert_called_once_with(10, 1)

        for status in ("to-do", "on-going", "in-review", "done"):
            self.backend.task_context.return_value["status"] = status
            with self.assertRaises(TaskError) as exc:
                await self.service.delete_task(MANAGER_ID, 1, 10)
            self.assertEqual(exc.exception.status_code, 409)

        self.backend.task_context.return_value["status"] = "pending-accept"
        self.backend.task_context.return_value["has_children"] = True
        with self.assertRaises(TaskError) as child_exc:
            await self.service.delete_task(MANAGER_ID, 1, 10)
        self.assertEqual(child_exc.exception.status_code, 409)

        self.backend.task_context.return_value = {
            "project_id": 1,
            "status": "to-do",
            "personal": True,
            "user_id": ASSIGNEE_ID,
            "has_children": False,
        }
        with self.assertRaises(TaskError) as owner_exc:
            await self.service.delete_task(MANAGER_ID, 1, 10)
        self.assertEqual(owner_exc.exception.status_code, 403)

        await self.service.delete_task(ASSIGNEE_ID, 1, 10)
        self.backend.delete_personal_task.assert_called_once_with(10, 1, ASSIGNEE_ID)


class TaskRepositoryReworkTests(unittest.TestCase):
    def test_official_and_personal_creation_store_their_expected_initial_status(self):
        cases = (
            (
                TaskCreate(
                    description="Official assignment.",
                    due_date=datetime.now(timezone.utc) + timedelta(days=1),
                    user_id=ASSIGNEE_ID,
                    personal=False,
                ),
                "pending-accept",
            ),
            (
                TaskCreate(
                    title="Personal task",
                    due_date=datetime.now(timezone.utc) + timedelta(days=1),
                    user_id=ASSIGNEE_ID,
                    personal=True,
                ),
                "to-do",
            ),
        )

        for request, expected_status in cases:
            with self.subTest(personal=request.personal):
                connection = ReworkCreationConnection()
                backend = TaskRepository(connection_factory=lambda: connection)
                task_id = backend.create(1, request, actor_user_id=MANAGER_ID)
                insert = next(
                    i
                    for i, statement in enumerate(connection.cursor_instance.statements)
                    if "INSERT INTO [Task]" in statement
                )
                parameters = connection.cursor_instance.parameters[insert]
                self.assertEqual(parameters[3], expected_status)
                self.assertEqual(parameters[4], 1 if request.personal else 0)
                self.assertEqual(parameters[5], ASSIGNEE_ID)
                self.assertEqual(parameters[6], 1)
                self.assertEqual(task_id, 10)
                self.assertTrue(connection.committed)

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

        task_id = backend.create(1, request, actor_user_id=MANAGER_ID)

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
        self.assertNotIn("[assigned_time]", cursor.statements[insert])
        self.assertEqual(cursor.parameters[insert][2], datetime(2030, 3, 10, 16, 59))
        self.assertEqual(cursor.parameters[insert][3], "to-do")
        self.assertEqual(task_id, 10)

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

        task_id = backend.create(1, request, actor_user_id=MANAGER_ID)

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
        self.assertEqual(task_id, 10)
        self.assertTrue(connection.committed)

    def test_complete_task_uses_getutcdate_for_complete_time(self):
        connection = Mock()
        cursor = connection.cursor.return_value
        cursor.fetchone.side_effect = [(1,), None]
        cursor.rowcount = 1
        backend = TaskRepository(connection_factory=lambda: connection)

        updated = backend.update_task_status_atomic(
            10,
            expected_status="in-review",
            new_status="done",
            review="Approved",
        )

        self.assertTrue(updated)
        update_sql = cursor.execute.call_args.args[0]
        self.assertIn("[complete_time] = GETUTCDATE()", update_sql)
        self.assertNotIn("GETDATE()", update_sql)
        connection.commit.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
