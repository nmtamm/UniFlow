"""Manual assignment REST tests with an isolated authorized-backend double."""

import copy
import unittest
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.manual_task_router import get_manual_task_service, router
from app.schemas.manual_tasks import ManualTaskResponse
from app.services.manual_task_services import ManualTaskError, ManualTaskService


def task():
    return {
        "id": 10, "project_id": 1, "description": "Write manual assignment API tests.",
        "assigned_time": "2026-11-13T12:00:00Z", "due_date": "2026-11-16T23:59:00+07:00",
        "user_id": 2, "status": "pending-accept", "personal": False,
        "parent_task_id": None, "sprint_id": None, "purpose_id": None, "resources": [],
    }


class ManualTaskApiTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.create.return_value = task()
        self.backend.update.return_value = task()
        self.backend.add_resource.return_value = {
            "id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf",
        }
        self.service = ManualTaskService(self.backend)
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_manual_task_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.body = {
            "description": "Write manual assignment API tests.",
            "due_date": "2026-11-16T23:59:00+07:00", "user_id": 2,
        }

    def create(self, body=None):
        return self.client.post("/api/projects/1/tasks", json=self.body if body is None else body)

    def patch(self, body):
        return self.client.patch("/api/tasks/10", json=body)

    def add(self, body=None):
        return self.client.post("/api/tasks/10/resources", json=body or {"link": "https://files.example.com/spec.pdf"})

    def remove(self):
        return self.client.delete("/api/tasks/10/resources/20")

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
        self.backend.create.return_value = {**task(), "status": "to-do", "personal": True}
        response = self.create({**self.body, "personal": True})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "to-do")
        self.assertTrue(response.json()["personal"])
        self.assertTrue(self.backend.create.call_args.args[1].personal)

    def test_rework_task_is_created_ready_in_todo(self):
        self.backend.create.return_value = {**task(), "status": "to-do", "personal": False, "parent_task_id": 3}
        response = self.create({**self.body, "personal": False, "is_rework": True, "parent_task_id": 3})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "to-do")
        self.assertFalse(response.json()["personal"])
        self.assertTrue(self.backend.create.call_args.args[1].is_rework)

    def test_assigned_task_cannot_skip_the_acceptance_step(self):
        self.backend.create.return_value = {**task(), "status": "to-do"}
        self.assertEqual(self.create().status_code, 502)

    def test_create_passes_optional_relationships_and_initial_links(self):
        self.body.update(parent_task_id=3, sprint_id=4, purpose_id=5,
                         resources=["https://files.example.com/spec.pdf?x=1&y=2#part"])
        response = self.create()
        self.assertEqual(response.status_code, 201)
        request = self.backend.create.call_args.args[1]
        self.assertEqual((request.parent_task_id, request.sprint_id, request.purpose_id), (3, 4, 5))
        self.assertEqual(request.resources, self.body["resources"])

    def test_create_rejects_untrusted_server_fields(self):
        # title and personal are client input; the rest belong to the server or the actor context.
        for field, value in (("manager_id", 1), ("actor_id", 1), ("role", "manager"),
                             ("status", "done"), ("assigned_time", "2026-11-13"),
                             ("project_id", 5)):
            with self.subTest(field=field):
                self.assertEqual(self.create({**self.body, field: value}).status_code, 422)
        self.backend.create.assert_not_called()

    def test_required_fields_and_strict_database_ids(self):
        for field in ("description", "due_date", "user_id"):
            body = copy.copy(self.body)
            del body[field]
            self.assertEqual(self.create(body).status_code, 422)
        for value in (None, 0, -1, True, "u_2", "2", 2.5, 2147483648):
            with self.subTest(user_id=value):
                self.assertEqual(self.create({**self.body, "user_id": value}).status_code, 422)
        self.backend.create.assert_not_called()

    def test_description_cannot_be_empty_or_whitespace(self):
        for value in ("", " \n ", None, 123):
            self.assertEqual(self.create({**self.body, "description": value}).status_code, 422)

    def test_due_date_requires_valid_datetime_with_timezone(self):
        for value in ("2026-11-16", "2026-11-16T23:59:00", "tomorrow", "2026-02-30T12:00:00Z", None):
            with self.subTest(value=value):
                self.assertEqual(self.create({**self.body, "due_date": value}).status_code, 422)

    def test_resource_links_require_http_or_https(self):
        for value in ("spec.pdf", "javascript:alert(1)", "file:///etc/passwd", "ftp://example.com/spec.pdf", " https://example.com", "https://example.com/a b", 123):
            with self.subTest(value=value):
                self.assertEqual(self.create({**self.body, "resources": [value]}).status_code, 422)
                self.assertEqual(self.add({"link": value}).status_code, 422)
        self.backend.create.assert_not_called()
        self.backend.add_resource.assert_not_called()

    def test_path_ids_are_positive_sql_ints_for_every_endpoint(self):
        for value in ("0", "-1", "abc", "2147483648"):
            with self.subTest(value=value):
                self.assertEqual(self.client.post(f"/api/projects/{value}/tasks", json=self.body).status_code, 422)
                self.assertEqual(self.client.patch(f"/api/tasks/{value}", json={"description": "New"}).status_code, 422)
                self.assertEqual(self.client.post(f"/api/tasks/{value}/resources", json={"link": "https://example.com"}).status_code, 422)
                self.assertEqual(self.client.delete(f"/api/tasks/10/resources/{value}").status_code, 422)

    def test_patch_preserves_omitted_fields(self):
        response = self.patch({"description": "New description"})
        self.assertEqual(response.status_code, 200)
        task_id, request = self.backend.update.call_args.args
        self.assertEqual(task_id, 10)
        self.assertEqual(request.model_dump(exclude_unset=True), {"description": "New description"})

    def test_patch_can_clear_nullable_relationships(self):
        response = self.patch({"parent_task_id": None, "sprint_id": None, "purpose_id": None})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.backend.update.call_args.args[1].model_dump(exclude_unset=True), {
            "parent_task_id": None, "sprint_id": None, "purpose_id": None,
        })

    def test_patch_can_reassign_to_a_concrete_member(self):
        self.assertEqual(self.patch({"user_id": 3}).status_code, 200)
        self.assertEqual(self.backend.update.call_args.args[1].user_id, 3)

    def test_patch_rejects_empty_null_core_and_unknown_fields(self):
        for body in ({}, {"description": None}, {"due_date": None}, {"user_id": None},
                     {"description": " "}, {"status": "done"}, {"personal": True},
                     {"resources": []}, {"manager_id": 1}):
            with self.subTest(body=body):
                self.assertEqual(self.patch(body).status_code, 422)
        self.backend.update.assert_not_called()

    def test_manager_only_core_edit_denial_is_preserved(self):
        self.backend.update.side_effect = ManualTaskError(403, "Only managers can modify core task details")
        response = self.patch({"description": "New"})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {"detail": "Only managers can modify core task details"})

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
        self.backend.remove_resource.side_effect = ManualTaskError(404, "Resource not found for this task.")
        response = self.remove()
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Resource not found for this task."})

    def test_known_failures_propagate_on_every_route(self):
        operations = ((self.create, self.backend.create),
                      (lambda: self.patch({"description": "New"}), self.backend.update),
                      (self.add, self.backend.add_resource), (self.remove, self.backend.remove_resource))
        for operation, method in operations:
            for code in (400, 401, 403, 404, 409, 503):
                with self.subTest(method=method, code=code):
                    method.side_effect = ManualTaskError(code, "Safe failure")
                    response = operation()
                    self.assertEqual(response.status_code, code)
                    self.assertEqual(response.json(), {"detail": "Safe failure"})
            method.side_effect = None

    def test_all_routes_fail_closed_until_backend_is_connected(self):
        self.app.dependency_overrides.clear()
        for response in (self.create(), self.patch({"description": "New"}), self.add(), self.remove()):
            self.assertEqual(response.status_code, 503)

    def test_invalid_creation_response_cannot_report_success(self):
        for changes in ({"id": 0}, {"project_id": 2}, {"user_id": 3}, {"status": "done"},
                        {"personal": True}, {"description": " "}, {"parent_task_id": 10},
                        {"due_date": "2026-11-12T00:00:00Z"}, {"assigned_time": "2026-11-13T12:00:00"},
                        {"resources": [{"id": 20, "task_id": 99, "link": "https://example.com"}]}):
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
        self.backend.create.return_value = ManualTaskResponse.model_validate(task())
        self.assertEqual(self.create().status_code, 201)

    def test_openapi_documents_four_routes_and_empty_delete_response(self):
        paths = self.client.get("/openapi.json").json()["paths"]
        self.assertIn("201", paths["/api/projects/{project_id}/tasks"]["post"]["responses"])
        self.assertIn("patch", paths["/api/tasks/{task_id}"])
        self.assertIn("201", paths["/api/tasks/{task_id}/resources"]["post"]["responses"])
        delete = paths["/api/tasks/{task_id}/resources/{resource_id}"]["delete"]
        self.assertNotIn("content", delete["responses"]["204"])


if __name__ == "__main__":
    unittest.main()
