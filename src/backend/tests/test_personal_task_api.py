"""Personal task creation HTTP & service contract tests."""

import unittest
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.personal_task_router import get_personal_task_service, router
from app.schemas.personal_tasks import PersonalTaskResponse
from app.services.personal_task_services import PersonalTaskError, PersonalTaskService


def task_payload(**updates):
    result = {
        "id": 10,
        "project_id": 1,
        "title": "Break down sprint deliverable",
        "description": "Draft checklist for personal tracking.",
        "assigned_time": "2026-11-20T00:30:00Z",
        "due_date": "2026-11-22T23:59:00+07:00",
        "user_id": 2,
        "status": "to-do",
        "personal": True,
        "parent_task_id": None,
        "sprint_id": None,
        "purpose_id": None,
        "resources": [],
    }
    result.update(updates)
    return result


class PersonalTaskApiTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.create.return_value = task_payload()
        self.backend.list_by_user.return_value = [task_payload()]
        self.backend.update.return_value = task_payload(title="Updated personal title")
        self.backend.add_resource.return_value = {
            "id": 5,
            "task_id": 10,
            "link": "https://files.example.com/notes.pdf",
        }
        self.service = PersonalTaskService(self.backend)
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_personal_task_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def create(self, project_id=1, **overrides):
        body = {
            "title": "Break down sprint deliverable",
            "description": "Draft checklist for personal tracking.",
            "due_date": "2026-11-22T23:59:00+07:00",
            "user_id": 2,
            "resources": [],
        }
        body.update(overrides)
        return self.client.post(f"/api/projects/{project_id}/personal-tasks", json=body)

    def test_create_returns_201_personal_task(self):
        response = self.create()
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["personal"])
        self.assertEqual(data["status"], "to-do")
        self.assertEqual(data["user_id"], 2)
        self.backend.create.assert_called_once()

    def test_list_returns_personal_tasks_for_user(self):
        response = self.client.get("/api/projects/1/personal-tasks?user_id=2")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 1)
        self.backend.list_by_user.assert_called_once_with(1, 2)

    def test_update_returns_200_and_preserves_personal_flag(self):
        response = self.client.patch(
            "/api/personal-tasks/10",
            json={"user_id": 2, "title": "Updated personal title"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["title"], "Updated personal title")

    def test_delete_returns_204_empty_body(self):
        response = self.client.delete("/api/personal-tasks/10?user_id=2")
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.backend.delete.assert_called_once_with(10, 2)

    def test_add_and_remove_resource(self):
        add_res = self.client.post(
            "/api/personal-tasks/10/resources",
            json={"user_id": 2, "link": "https://files.example.com/notes.pdf"},
        )
        self.assertEqual(add_res.status_code, 201)
        self.assertEqual(add_res.json()["task_id"], 10)

        del_res = self.client.delete("/api/personal-tasks/10/resources/5?user_id=2")
        self.assertEqual(del_res.status_code, 204)
        self.backend.remove_resource.assert_called_once_with(10, 5, 2)

    def test_validation_rejects_blank_title_naive_date_and_empty_patch(self):
        self.assertEqual(self.create(title="   ").status_code, 422)
        self.assertEqual(self.create(title="x" * 101).status_code, 422)
        self.assertEqual(self.create(due_date="2026-11-22T23:59:00").status_code, 422)
        self.assertEqual(self.create(resources=["not-a-url"]).status_code, 422)
        self.assertEqual(
            self.client.patch("/api/personal-tasks/10", json={"user_id": 2}).status_code,
            422,
        )

    def test_service_rejects_non_personal_or_wrong_owner_backend_results(self):
        self.backend.create.return_value = task_payload(personal=False)
        self.assertEqual(self.create().status_code, 502)

        self.backend.create.return_value = task_payload(user_id=999)
        self.assertEqual(self.create().status_code, 502)

        self.backend.list_by_user.return_value = [task_payload(user_id=999)]
        self.assertEqual(
            self.client.get("/api/projects/1/personal-tasks?user_id=2").status_code, 502
        )

    def test_repository_returns_503_when_db_unavailable(self):
        from app.services.personal_task_repository import PersonalTaskRepository

        repo = PersonalTaskRepository(connection_factory=lambda: None)
        self.app.dependency_overrides[get_personal_task_service] = lambda: PersonalTaskService(repo)
        self.assertEqual(self.create().status_code, 503)
        self.assertEqual(
            self.client.get("/api/projects/1/personal-tasks?user_id=2").status_code, 503
        )
        self.assertEqual(
            self.client.patch(
                "/api/personal-tasks/10", json={"user_id": 2, "title": "New"}
            ).status_code,
            503,
        )
        self.assertEqual(self.client.delete("/api/personal-tasks/10?user_id=2").status_code, 503)

    def test_multipart_upload_forwards_files_and_web_links(self):
        self.backend.create.return_value = task_payload(
            personal=False,
            status="pending-accept",
            resources=[
                {"id": 1, "task_id": 10, "link": "https://example.com/spec.pdf"},
                {"id": 2, "task_id": 10, "link": "https://b2.example.com/tasks/abc_report.txt"},
            ],
        )
        res = self.client.post(
            "/api/projects/1/personal-tasks",
            data={
                "title": "Break down sprint deliverable",
                "description": "With attachment",
                "due_date": "2026-11-22T23:59:00+07:00",
                "user_id": "2",
                "personal": "false",
                "resources": "https://example.com/spec.pdf",
            },
            files=[("files", ("report.txt", b"hello world", "text/plain"))],
        )
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertFalse(data["personal"])
        self.assertEqual(data["status"], "pending-accept")
        self.assertEqual(len(data["resources"]), 2)
        self.assertEqual(len(self.backend.create.call_args.kwargs["files"]), 1)

    def test_known_errors_propagate(self):
        self.backend.create.side_effect = PersonalTaskError(404, "Project not found.")
        res = self.create()
        self.assertEqual(res.status_code, 404)
        self.assertEqual(res.json(), {"detail": "Project not found."})

    def test_accepts_typed_model_response(self):
        self.backend.create.return_value = PersonalTaskResponse.model_validate(task_payload())
        self.assertEqual(self.create().status_code, 201)

    def test_openapi_documents_personal_task_routes(self):
        paths = self.client.get("/openapi.json").json()["paths"]
        self.assertIn("/api/projects/{project_id}/personal-tasks", paths)
        self.assertIn("post", paths["/api/projects/{project_id}/personal-tasks"])
        self.assertIn("get", paths["/api/projects/{project_id}/personal-tasks"])
        self.assertIn("/api/personal-tasks/{task_id}", paths)
        self.assertIn("patch", paths["/api/personal-tasks/{task_id}"])
        self.assertIn("delete", paths["/api/personal-tasks/{task_id}"])
        self.assertIn("/api/personal-tasks/{task_id}/resources", paths)
        self.assertIn("/api/personal-tasks/{task_id}/resources/{resource_id}", paths)


if __name__ == "__main__":
    unittest.main()
