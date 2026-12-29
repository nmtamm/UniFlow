"""The edit route of an extraction candidate, in both shapes it accepts.

Attaching a file to a candidate needs multipart, so this route takes the same shape manual
task creation does — the candidate as a JSON ``task`` part plus any number of ``files``
parts — while still accepting a plain JSON body for a save with no file. Both paths are
driven here, along with what happens when storage refuses the upload.

Like ``test_unit_auth_api``, importing the router pulls in the project's integrations, so this
module needs ``pyodbc``, ``discord.py``, ``google-genai`` and ``python-multipart``
installed, and ``GEMINI_API_KEY_1`` … ``_10`` set in ``src/backend/.env``. Failures from a
bare environment are the environment, not the change.
"""

import json
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.extraction import ExtractionError
from app.routers.task_router import router
from app.utils.auth_token import get_current_user_id

URL = "/api/7/projects/1/extracted-tasks/31"
CANDIDATE = {
    "id": 31,
    "title": "Review the prototype",
    "description": "Check the interactive draft.",
    "user_id": 12,
    "due_date": "2026-12-10T23:59:00",
    "purpose_id": 5,
    "sprint_id": None,
    "attachments": ["https://example.com/spec.pdf"],
}


class ExtractedTaskEditApiTests(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.service.edit_extracted_task = AsyncMock(return_value=True)
        # The route constructs the service directly; patch that construction site.
        patcher = patch(
            "app.routers.task_router.ExtractionService", return_value=self.service
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        app = FastAPI()
        app.dependency_overrides[get_current_user_id] = lambda: 7
        app.include_router(router, prefix="/api")
        self.client = TestClient(app)

    @property
    def saved(self):
        return self.service.edit_extracted_task.call_args.args[0]

    @property
    def uploaded(self):
        return self.service.edit_extracted_task.call_args.kwargs["files"]

    def test_a_json_body_saves_the_candidate_with_no_files(self):
        response = self.client.post(URL, json=CANDIDATE)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["success"])
        self.assertEqual(self.saved.attachments, ["https://example.com/spec.pdf"])
        self.assertEqual(self.uploaded, [])

    def test_a_multipart_form_carries_the_candidate_and_its_files_together(self):
        response = self.client.post(
            URL,
            data={"task": json.dumps(CANDIDATE)},
            files=[
                ("files", ("spec.pdf", b"pdf bytes", "application/pdf")),
                ("files", ("notes.md", b"# notes", "text/markdown")),
            ],
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.saved.id, 31)
        # The links the candidate keeps travel in the task part; the files are separate and
        # the service appends them.
        self.assertEqual(self.saved.attachments, ["https://example.com/spec.pdf"])
        self.assertEqual(
            [item.filename for item in self.uploaded], ["spec.pdf", "notes.md"]
        )

    def test_a_form_without_the_task_part_is_a_validation_error(self):
        response = self.client.post(
            URL,
            data={"nope": "1"},
            files=[("files", ("spec.pdf", b"x", "application/pdf"))],
        )
        self.assertEqual(response.status_code, 422)
        self.service.edit_extracted_task.assert_not_called()

    def test_a_candidate_with_no_assignee_and_no_deadline_is_accepted(self):
        # The columns are nullable and extraction often finds neither, so a save whose
        # whole point is to attach a file to such a candidate must not be a 422.
        response = self.client.post(
            URL,
            data={"task": json.dumps({**CANDIDATE, "user_id": None, "due_date": None})},
            files=[("files", ("spec.pdf", b"x", "application/pdf"))],
        )
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(self.saved.user_id)
        self.assertIsNone(self.saved.due_date)
        self.assertEqual([item.filename for item in self.uploaded], ["spec.pdf"])

    def test_a_malformed_candidate_is_a_validation_error(self):
        response = self.client.post(
            URL, data={"task": json.dumps({**CANDIDATE, "id": "thirty-one"})}
        )
        self.assertEqual(response.status_code, 422)
        self.service.edit_extracted_task.assert_not_called()

    def test_a_failed_upload_answers_502_and_names_the_file(self):
        self.service.edit_extracted_task.side_effect = ExtractionError(
            502, "Failed to upload file 'spec.pdf' to storage."
        )
        response = self.client.post(
            URL,
            data={"task": json.dumps(CANDIDATE)},
            files=[("files", ("spec.pdf", b"x", "application/pdf"))],
        )
        # Not a blanket 500: the client can tell a storage problem from a bad request.
        self.assertEqual(response.status_code, 502)
        self.assertIn("spec.pdf", response.json()["detail"])

    def test_a_refused_save_answers_500(self):
        self.service.edit_extracted_task.return_value = False
        response = self.client.post(URL, json=CANDIDATE)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json()["detail"], "Failed to edit extracted task.")

    def test_user_id_mismatch_answers_403(self):
        response = self.client.post(
            "/api/99/projects/1/extracted-tasks/31", json=CANDIDATE
        )
        self.assertEqual(response.status_code, 403)
        self.service.edit_extracted_task.assert_not_called()


if __name__ == "__main__":
    unittest.main()
