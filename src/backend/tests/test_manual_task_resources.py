"""Attaching files to a task that already exists.

The link form of ``POST …/tasks/{task_id}/resources`` could never carry a file: a file's
stored value is a Backblaze object key, which only the server can mint. So the route takes
two body shapes, and these tests pin both — that a JSON body still means one pasted link,
and that a multipart body means uploads, with the same permission and status rules.

Needs ``pyodbc`` (the router imports the repository) and ``python-multipart`` (the multipart
bodies). No database is touched: the route gets a Mock service, and the service gets a Mock
backend and a fake storage backend.
"""

import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.manual_task_router import get_manual_task_service, router
from app.schemas.manual_tasks import ResourceCreate, TaskResource
from app.services.tasks.repository import ManualTaskError
from app.services.tasks.service import ManualTaskService
from app.utils.auth_token import get_current_user_id

ACTOR_ID = 7
ASSIGNEE_ID = 5
OUTSIDER_ID = 9
TASK_ID = 2
PROJECT_ID = 1
URL = f"/api/{ACTOR_ID}/projects/{PROJECT_ID}/tasks/{TASK_ID}/resources"
KEY_PREFIX = f"tasks/{'a' * 32}_"


class ResourceRouteTests(unittest.TestCase):
    """One route, two body shapes, and the service method each one reaches."""

    def setUp(self):
        self.service = Mock()
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_manual_task_service] = lambda: self.service
        app.dependency_overrides[get_current_user_id] = lambda: ACTOR_ID
        self.client = TestClient(app)

    @staticmethod
    def part(name, content_type="application/pdf"):
        return ("files", (name, b"file body", content_type))

    def test_a_json_body_is_still_one_pasted_link(self):
        link = "https://files.example.com/spec.pdf"
        self.service.add_resource.return_value = TaskResource(
            id=20, task_id=TASK_ID, link=link
        )
        response = self.client.post(URL, json={"link": link})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json(), {"id": 20, "task_id": TASK_ID, "link": link})
        self.assertEqual(
            self.service.add_resource.call_args.args[1], ResourceCreate(link=link)
        )
        self.service.add_resource_files.assert_not_called()

    def test_a_multipart_body_uploads_every_file_it_carries(self):
        self.service.add_resource_files.return_value = [
            TaskResource(id=21, task_id=TASK_ID, link=f"{KEY_PREFIX}spec.pdf"),
            TaskResource(id=22, task_id=TASK_ID, link=f"{KEY_PREFIX}plan.png"),
        ]
        response = self.client.post(
            URL, files=[self.part("spec.pdf"), self.part("plan.png", "image/png")]
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            [row["link"] for row in response.json()],
            [f"{KEY_PREFIX}spec.pdf", f"{KEY_PREFIX}plan.png"],
        )
        uploads = self.service.add_resource_files.call_args.args[1]
        self.assertEqual(
            [upload.filename for upload in uploads], ["spec.pdf", "plan.png"]
        )
        self.service.add_resource.assert_not_called()

    def test_a_multipart_body_with_no_file_is_a_validation_error(self):
        response = self.client.post(URL, data={"nothing": "here"})
        self.assertEqual(response.status_code, 422)
        self.service.add_resource_files.assert_not_called()
        self.service.add_resource.assert_not_called()

    def test_a_link_that_is_not_a_link_is_still_refused(self):
        self.assertEqual(
            self.client.post(URL, json={"link": "has space"}).status_code, 422
        )
        self.assertEqual(self.client.post(URL, json={}).status_code, 422)
        self.service.add_resource.assert_not_called()

    def test_the_body_is_never_read_for_someone_else_s_user_id(self):
        other = f"/api/{ACTOR_ID + 1}/projects/{PROJECT_ID}/tasks/{TASK_ID}/resources"
        for response in (
            self.client.post(other, json={"link": "https://e.example.com/a"}),
            self.client.post(other, files=[self.part("spec.pdf")]),
        ):
            self.assertEqual(response.status_code, 403)
        self.service.add_resource.assert_not_called()
        self.service.add_resource_files.assert_not_called()

    def test_a_storage_failure_keeps_its_own_status(self):
        self.service.add_resource_files.side_effect = ManualTaskError(
            502, "Failed to upload file 'spec.pdf' to storage."
        )
        response = self.client.post(URL, files=[self.part("spec.pdf")])
        self.assertEqual(response.status_code, 502)
        self.assertEqual(
            response.json(), {"detail": "Failed to upload file 'spec.pdf' to storage."}
        )


class Upload:
    """What Starlette hands the service for one multipart file part."""

    def __init__(self, filename, content_type="application/pdf"):
        self.filename = filename
        self.file = object()
        self.content_type = content_type


class ResourceFileServiceTests(unittest.TestCase):
    """The rules the service applies before a single byte is written."""

    def service(
        self, status="to-do", personal=False, role="Manager", fail_upload=False
    ):
        service = ManualTaskService(backend=Mock())
        service.backend.get_project_tasks.return_value = [SimpleNamespace(id=TASK_ID)]
        service.backend.task_context.return_value = {
            "project_id": PROJECT_ID,
            "status": status,
            "personal": personal,
            "user_id": ASSIGNEE_ID,
        }
        self.rows = 0

        def add_resource(task_id, request):
            self.rows += 1
            return TaskResource(id=100 + self.rows, task_id=task_id, link=request.link)

        service.backend.add_resource.side_effect = add_resource
        service.database_services = SimpleNamespace(
            projects=SimpleNamespace(get_role=lambda user_id, project_id: role)
        )
        self.uploaded = []

        def upload(file_obj, filename, content_type=None):
            if fail_upload:
                raise RuntimeError("storage is unreachable")
            self.uploaded.append(filename)
            return f"{KEY_PREFIX}{filename}"

        service.external_services = SimpleNamespace(
            backblaze=SimpleNamespace(upload_stream_to_backblaze=upload)
        )
        return service

    def refuses(self, service, files=None, user_id=ASSIGNEE_ID):
        with self.assertRaises(ManualTaskError) as refusal:
            service.add_resource_files(
                TASK_ID, files or [Upload("spec.pdf")], user_id, PROJECT_ID
            )
        return refusal.exception

    def test_each_file_becomes_one_resource_row_holding_its_object_key(self):
        service = self.service()
        created = service.add_resource_files(
            TASK_ID,
            [Upload("spec.pdf"), Upload("plan.png", "image/png")],
            ASSIGNEE_ID,
            PROJECT_ID,
        )
        # Stored as keys, not as URLs: a presigned URL expires, a key does not. Signing is
        # list_resources' job, on every read.
        self.assertEqual(
            [row.link for row in created],
            [f"{KEY_PREFIX}spec.pdf", f"{KEY_PREFIX}plan.png"],
        )
        self.assertEqual([row.id for row in created], [101, 102])

    def test_a_file_input_nobody_touched_writes_nothing(self):
        """A browser sends a nameless part for an untouched input."""
        service = self.service()
        refusal = self.refuses(service, files=[Upload("")])
        self.assertEqual(refusal.status_code, 400)
        service.backend.add_resource.assert_not_called()

    def test_a_storage_failure_leaves_the_task_s_resources_alone(self):
        service = self.service(fail_upload=True)
        refusal = self.refuses(service)
        self.assertEqual(refusal.status_code, 502)
        self.assertIn("spec.pdf", refusal.detail)
        service.backend.add_resource.assert_not_called()

    def test_a_task_in_review_or_done_takes_no_more_files(self):
        for status in ("in-review", "done"):
            with self.subTest(status=status):
                service = self.service(status=status)
                self.assertEqual(self.refuses(service).status_code, 409)
                self.assertEqual(self.uploaded, [])

    def test_only_the_assignee_or_a_manager_may_attach(self):
        service = self.service(role="Member")
        refusal = self.refuses(service, user_id=OUTSIDER_ID)
        self.assertEqual(refusal.status_code, 403)
        self.assertEqual(self.uploaded, [])
        # The assignee needs no role of their own.
        self.assertEqual(
            len(
                service.add_resource_files(
                    TASK_ID, [Upload("spec.pdf")], ASSIGNEE_ID, PROJECT_ID
                )
            ),
            1,
        )

    def test_a_personal_task_stays_private_to_its_owner(self):
        service = self.service(personal=True, role="Manager")
        self.assertEqual(self.refuses(service, user_id=OUTSIDER_ID).status_code, 403)
        self.assertEqual(self.uploaded, [])

    def test_a_task_from_another_project_is_not_found(self):
        service = self.service()
        service.backend.get_project_tasks.return_value = []
        self.assertEqual(self.refuses(service).status_code, 404)
        self.assertEqual(self.uploaded, [])


if __name__ == "__main__":
    unittest.main()
