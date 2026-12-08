"""The attachment rules an extraction candidate's edit route depends on.

Only ``app.services.extraction.attachments`` is imported, so these run without pyodbc,
boto3 or a database: the module takes its Backblaze calls as arguments for exactly that
reason. The route wiring on top of it is covered from the frontend
(``ExtractedTaskList.test.tsx``), which drives the multipart request end to end.
"""

import unittest

from app.services.extraction.attachments import (
    display_attachment,
    is_web_link,
    merge_attachments,
    restore_attachment_key,
    upload_attachments,
)

# A key exactly as BackblazeStorageBackend.object_key_for mints one: prefix, uuid4 hex,
# underscore, filename. restore_attachment_key recognises that shape and nothing else.
KEY = "tasks/9f2cdeadbeef4a1b8c3d5e6f70819203_spec.pdf"
SIGNED = (
    f"https://s3.us-west-000.backblazeb2.com/uniflow/{KEY}"
    "?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"
)


class Upload:
    """The parts of Starlette's UploadFile these helpers touch."""

    def __init__(self, filename, content_type="application/pdf"):
        self.filename = filename
        self.content_type = content_type
        self.file = object()


class AttachmentValueTests(unittest.TestCase):
    def test_a_stored_object_key_is_not_a_web_link(self):
        self.assertTrue(is_web_link("https://example.com/spec"))
        self.assertTrue(is_web_link("http://example.com/spec"))
        self.assertFalse(is_web_link(KEY))

    def test_a_key_is_signed_for_display_and_a_link_is_left_alone(self):
        self.assertEqual(
            display_attachment(KEY, lambda key: f"signed:{key}"), f"signed:{KEY}"
        )
        self.assertEqual(
            display_attachment("https://example.com/spec", lambda key: "signed"),
            "https://example.com/spec",
        )

    def test_a_signing_failure_falls_back_to_the_raw_key(self):
        def broken(_key):
            raise RuntimeError("no credentials")

        # The candidate still loads; one unopenable row beats a 500 for the whole list.
        self.assertEqual(display_attachment(KEY, broken), KEY)


class RestoreAttachmentKeyTests(unittest.TestCase):
    """The round trip that keeps a replace-the-whole-list edit from corrupting a file.

    The read path signs a stored key, so the next save sends that presigned URL back.
    Stored as-is it would replace a permanent key with a URL that expires in a week — and
    one too long for ``Temp_Extracted_Task_Resource.url``, which is NVARCHAR(255).

    The key is read out of the URL's own path, so this needs no database read: that is what
    lets the edit path leave the repository alone.
    """

    def test_a_presigned_url_maps_back_onto_its_key(self):
        self.assertEqual(restore_attachment_key(SIGNED), KEY)

    def test_a_bucket_in_the_host_instead_of_the_path_still_matches(self):
        signed = (
            f"https://uniflow.s3.us-west-000.backblazeb2.com/{KEY}?X-Amz-Signature=a"
        )
        self.assertEqual(restore_attachment_key(signed), KEY)

    def test_a_percent_encoded_path_is_decoded_first(self):
        signed = (
            "https://s3.example.com/uniflow/tasks/"
            f"{'a' * 32}_quarterly%20report.pdf?X-Amz-Signature=a"
        )
        self.assertEqual(
            restore_attachment_key(signed),
            f"tasks/{'a' * 32}_quarterly report.pdf",
        )

    def test_a_pasted_link_is_kept_as_it_is(self):
        self.assertEqual(
            restore_attachment_key("https://example.com/spec"),
            "https://example.com/spec",
        )

    def test_a_key_sent_straight_back_is_unchanged(self):
        self.assertEqual(restore_attachment_key(KEY), KEY)

    def test_an_unsigned_url_is_never_read_as_a_key(self):
        # Without a signature it is not a URL this app handed out, whatever its path says.
        plain = f"https://example.com/uniflow/{KEY}"
        self.assertEqual(restore_attachment_key(plain), plain)

    def test_a_signed_url_with_no_key_shaped_path_is_left_alone(self):
        other = "https://s3.example.com/uniflow/reports/summary.pdf?X-Amz-Signature=a"
        self.assertEqual(restore_attachment_key(other), other)


class MergeAttachmentsTests(unittest.TestCase):
    def test_kept_links_come_first_then_the_files_just_uploaded(self):
        self.assertEqual(
            merge_attachments(["https://example.com/spec"], [KEY]),
            ["https://example.com/spec", KEY],
        )

    def test_blanks_are_dropped_and_values_are_trimmed(self):
        self.assertEqual(
            merge_attachments(["  https://example.com/spec  ", "", "   "], []),
            ["https://example.com/spec"],
        )

    def test_duplicates_collapse_so_saving_twice_cannot_double_a_link(self):
        self.assertEqual(
            merge_attachments(
                ["https://example.com/spec", "https://example.com/spec"], [KEY, KEY]
            ),
            ["https://example.com/spec", KEY],
        )


class UploadAttachmentsTests(unittest.TestCase):
    def setUp(self):
        self.calls = []

    def upload(self, file_obj, filename, content_type):
        self.calls.append((filename, content_type))
        return f"tasks/{filename}"

    @staticmethod
    def on_error(filename, exc):
        return RuntimeError(f"Failed to upload file '{filename}' to storage.")

    def test_every_named_file_is_uploaded_in_order(self):
        keys = upload_attachments(
            [Upload("spec.pdf"), Upload("notes.md", "text/markdown")],
            self.upload,
            self.on_error,
        )
        self.assertEqual(keys, ["tasks/spec.pdf", "tasks/notes.md"])
        self.assertEqual(
            self.calls, [("spec.pdf", "application/pdf"), ("notes.md", "text/markdown")]
        )

    def test_an_empty_part_from_an_untouched_file_input_is_skipped(self):
        self.assertEqual(
            upload_attachments([Upload("")], self.upload, self.on_error), []
        )
        self.assertEqual(self.calls, [])

    def test_no_files_at_all_is_not_an_error(self):
        self.assertEqual(upload_attachments(None, self.upload, self.on_error), [])

    def test_a_storage_failure_stops_the_save_and_names_the_file(self):
        def failing(_file, _filename, _content_type):
            raise OSError("bucket unreachable")

        with self.assertRaises(RuntimeError) as caught:
            upload_attachments([Upload("spec.pdf")], failing, self.on_error)
        # The attachment is never silently dropped: the edit fails instead.
        self.assertIn("spec.pdf", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
