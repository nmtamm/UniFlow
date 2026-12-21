"""The read → edit round trip of a candidate's attachments, through the real service.

This is the pairing the design turns on. The read path signs a stored Backblaze object key
so the browser can open it; the edit path replaces the candidate's whole attachment list
with what the browser sends back — which is that signed URL. Written down as it arrives it
would swap a permanent key for one that expires in a week and does not fit the column
(`Temp_Extracted_Task_Resource.url` is `NVARCHAR(255)`), so the service maps it home first.
`test_unit_extraction_attachments` covers the rules alone; this covers them wired up.

Importing the service pulls in the project's integrations, so this module needs ``pyodbc``
and ``boto3`` installed — Backblaze and the database themselves are faked here and never
reached.
"""

import asyncio
import unittest
from unittest.mock import Mock

from app.error.extraction import ExtractionError
from app.schemas.task import ExtractedTaskResponse
from app.services.extraction.service import ExtractionService

KEY = "tasks/9f2cdeadbeef4a1b8c3d5e6f70819203_spec.pdf"
LINK = "https://example.com/release-notes"
DUE = "2026-12-10T23:59:00"


def signed(object_key: str) -> str:
    return f"https://s3.us-west-000.backblazeb2.com/uniflow/{object_key}?X-Amz-Signature=abc"


def stored_candidate(attachments):
    """A candidate as the extraction repository returns it (not a saved task)."""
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


def edited(attachments):
    return stored_candidate(attachments)


class ExtractionAttachmentServiceTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        # Return a fresh model per read: the read path signs in place, and one test's
        # signed URLs must not leak into another test's "stored value" assertions.
        self.backend.get_extracted_tasks.side_effect = (
            lambda project_id: [stored_candidate([LINK, KEY])]
        )
        self.backend.get_extracted_task.return_value = stored_candidate([LINK, KEY])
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
        listed = asyncio.run(self.service.get_extracted_tasks(1))[0].attachments
        self.assertEqual(listed, [LINK, signed(KEY)])

    def test_a_signed_url_sent_back_is_stored_as_its_key_again(self):
        listed = asyncio.run(self.service.get_extracted_tasks(1))[0].attachments
        asyncio.run(self.service.edit_extracted_task(edited(listed), files=[]))
        self.assertEqual(self.written, [LINK, KEY])
        # And so it still fits the column it has to go in.
        self.assertTrue(all(len(value) <= 255 for value in self.written))

    def test_uploaded_files_are_appended_to_the_list_the_client_keeps(self):
        asyncio.run(self.service.edit_extracted_task(edited([LINK]), files=[self.upload()]))
        self.assertEqual(self.written, [LINK, "tasks/new_notes.md"])

    def test_an_empty_list_with_a_file_drops_the_links_and_keeps_the_file(self):
        asyncio.run(self.service.edit_extracted_task(edited([]), files=[self.upload()]))
        self.assertEqual(self.written, ["tasks/new_notes.md"])

    def test_saving_reads_nothing_back_from_the_candidate(self):
        # The key comes out of the signed URL itself, so the edit path touches no read at
        # all — in particular it does not call get_extracted_task on the backend.
        listed = asyncio.run(self.service.get_extracted_tasks(1))[0].attachments
        asyncio.run(self.service.edit_extracted_task(edited(listed), files=[]))
        self.assertEqual(self.written, [LINK, KEY])
        self.backend.get_extracted_task.assert_not_called()

    def test_a_candidate_with_no_assignee_or_deadline_still_saves(self):
        listed = asyncio.run(self.service.get_extracted_tasks(1))[0].attachments
        candidate = edited(listed)
        candidate.user_id = None
        candidate.due_date = None
        asyncio.run(self.service.edit_extracted_task(candidate, files=[self.upload()]))
        self.assertEqual(self.written, [LINK, KEY, "tasks/new_notes.md"])

    def test_a_storage_failure_leaves_the_candidate_untouched(self):
        self.storage.upload_stream_to_backblaze.side_effect = OSError("bucket down")
        with self.assertRaises(ExtractionError) as caught:
            asyncio.run(
                self.service.edit_extracted_task(edited([LINK]), files=[self.upload()])
            )
        self.assertEqual(caught.exception.status_code, 502)
        self.assertIn("notes.md", caught.exception.detail)
        self.backend.edit_extracted_task.assert_not_called()

    def test_promotion_reads_the_stored_values_not_the_signed_ones(self):
        # The single-candidate read path scans the project's candidates and does not sign
        # them, so the stored key is what a promotion sees.
        result = asyncio.run(self.service.get_extracted_task(1, 31))
        self.assertEqual(result.attachments, [LINK, KEY])
        self.storage.get_backblaze_url.assert_not_called()


if __name__ == "__main__":
    unittest.main()
