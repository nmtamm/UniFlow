"""The read → edit round trip of a candidate's attachments, through the real service.

This is the pairing the design turns on. The read path signs a stored Backblaze object key
so the browser can open it; the edit path replaces the candidate's whole attachment list
with what the browser sends back — which is that signed URL. Written down as it arrives it
would swap a permanent key for one that expires in a week and does not fit the column
(`Temp_Extracted_Task_Resource.url` is `NVARCHAR(255)`), so the service maps it home first.
``test_extraction_attachments`` covers the rules alone; this covers them wired up.

Importing the service pulls in the project's integrations, so this module needs ``pyodbc``
and ``boto3`` installed — Backblaze and the database themselves are faked here and never
reached.
"""

import unittest
from unittest.mock import Mock

from app.schemas.task import ExtractedTaskResponse, TaskResponse
from app.services.extraction.service import ExtractionService

KEY = "tasks/9f2cdeadbeef4a1b8c3d5e6f70819203_spec.pdf"
LINK = "https://example.com/release-notes"
DUE = "2026-12-10T23:59:00"


def signed(object_key: str) -> str:
    return f"https://s3.us-west-000.backblazeb2.com/uniflow/{object_key}?X-Amz-Signature=abc"


def stored_task(attachments):
    return TaskResponse(
        id=31,
        title="Review the prototype",
        description="Check the draft.",
        assigned_time=None,
        due_date=DUE,
        personal=False,
        user_id=12,
        project_id=1,
        sprint_id=None,
        purpose_id=None,
        attachments=attachments,
        status="",
        parent_task_id=None,
        review=None,
        is_rework=False,
    )


def edited(attachments):
    return ExtractedTaskResponse(
        id=31,
        title="Review the prototype",
        description="Check the draft.",
        user_id=12,
        due_date=DUE,
        purpose_id=None,
        sprint_id=None,
        attachments=attachments,
    )


class ExtractionAttachmentServiceTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.get_extracted_tasks.return_value = [
            {"id": 31, "title": "Review the prototype", "attachments": [LINK, KEY]}
        ]
        self.backend.get_extracted_task.return_value = stored_task([LINK, KEY])
        self.backend.edit_extracted_task.return_value = True

        self.service = ExtractionService(backend=self.backend)
        self.storage = Mock()
        self.storage.get_backblaze_url.side_effect = signed
        self.storage.upload_stream_to_backblaze.side_effect = (
            lambda file_obj, filename, content_type: f"tasks/new_{filename}"
        )
        self.service.external_services = Mock(backblaze=self.storage)

    @property
    def written(self):
        return self.backend.edit_extracted_task.call_args.args[0].attachments

    @staticmethod
    def upload(filename="notes.md"):
        return Mock(filename=filename, content_type="text/markdown", file=object())

    def test_reading_signs_the_keys_and_leaves_the_links_alone(self):
        listed = self.service.get_extracted_tasks(1)[0]["attachments"]
        self.assertEqual(listed, [LINK, signed(KEY)])

    def test_a_signed_url_sent_back_is_stored_as_its_key_again(self):
        listed = self.service.get_extracted_tasks(1)[0]["attachments"]
        self.service.edit_extracted_task(edited(listed), files=[])
        self.assertEqual(self.written, [LINK, KEY])
        # And so it still fits the column it has to go in.
        self.assertTrue(all(len(value) <= 255 for value in self.written))

    def test_uploaded_files_are_appended_to_the_list_the_client_keeps(self):
        self.service.edit_extracted_task(edited([LINK]), files=[self.upload()])
        self.assertEqual(self.written, [LINK, "tasks/new_notes.md"])

    def test_an_empty_list_with_a_file_drops_the_links_and_keeps_the_file(self):
        self.service.edit_extracted_task(edited([]), files=[self.upload()])
        self.assertEqual(self.written, ["tasks/new_notes.md"])

    def test_saving_reads_nothing_back_from_the_candidate(self):
        # The key comes out of the signed URL itself, so the edit path touches no read at
        # all — and in particular does not depend on get_extracted_task, which answers None
        # for a candidate it cannot build a whole task out of (one with no assignee).
        self.backend.get_extracted_task.return_value = None
        listed = self.service.get_extracted_tasks(1)[0]["attachments"]
        self.service.edit_extracted_task(edited(listed), files=[])
        self.assertEqual(self.written, [LINK, KEY])
        self.backend.get_extracted_task.assert_not_called()

    def test_a_candidate_with_no_assignee_or_deadline_still_saves(self):
        listed = self.service.get_extracted_tasks(1)[0]["attachments"]
        candidate = edited(listed)
        candidate.user_id = None
        candidate.due_date = None
        self.service.edit_extracted_task(candidate, files=[self.upload()])
        self.assertEqual(self.written, [LINK, KEY, "tasks/new_notes.md"])

    def test_a_storage_failure_leaves_the_candidate_untouched(self):
        self.storage.upload_stream_to_backblaze.side_effect = OSError("bucket down")
        with self.assertRaises(Exception) as caught:
            self.service.edit_extracted_task(edited([LINK]), files=[self.upload()])
        self.assertIn("notes.md", str(caught.exception))
        self.backend.edit_extracted_task.assert_not_called()

    def test_promotion_reads_the_stored_values_not_the_signed_ones(self):
        # A presigned URL copied into the task's own resources would expire; the key does
        # not, and the task's read path signs it the same way.
        self.assertEqual(self.service.get_extracted_task(31).attachments, [LINK, KEY])
        self.storage.get_backblaze_url.assert_not_called()


if __name__ == "__main__":
    unittest.main()
