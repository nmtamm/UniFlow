import io
import os
import tempfile
import unittest
from unittest.mock import Mock

from app.services.storage.backblaze import BackblazeStorageBackend


class BackblazeStorageBackendTests(unittest.TestCase):
    def test_stream_upload_uses_instance_client_and_bucket(self):
        client = Mock()
        file_obj = io.BytesIO(b"attachment")
        backend = BackblazeStorageBackend(client=client, bucket_name="test-bucket")

        key = backend.upload_stream_to_backblaze(
            file_obj, "../report.txt", "text/plain"
        )

        # The object key is what comes back, not a URL: it is the value that gets stored,
        # and reading an attachment signs it then. Nothing is signed on upload.
        upload = client.upload_fileobj.call_args.kwargs
        self.assertEqual(key, upload["Key"])
        self.assertIs(upload["Fileobj"], file_obj)
        self.assertEqual(upload["Bucket"], "test-bucket")
        self.assertEqual(upload["ExtraArgs"], {"ContentType": "text/plain"})
        self.assertTrue(key.startswith("tasks/"))
        # The directory part of the name never reaches the key.
        self.assertTrue(key.endswith("_report.txt"))
        self.assertNotIn("..", key)
        client.generate_presigned_url.assert_not_called()

    def test_get_backblaze_url_signs_a_stored_key_for_a_week(self):
        client = Mock()
        client.generate_presigned_url.return_value = "https://example.test/download"
        backend = BackblazeStorageBackend(client=client, bucket_name="test-bucket")

        self.assertEqual(
            backend.get_backblaze_url("tasks/abc_report.txt"),
            "https://example.test/download",
        )
        client.generate_presigned_url.assert_called_once_with(
            ClientMethod="get_object",
            Params={"Bucket": "test-bucket", "Key": "tasks/abc_report.txt"},
            ExpiresIn=604800,
        )

    def test_whitespace_in_a_filename_never_reaches_the_key(self):
        backend = BackblazeStorageBackend(client=Mock(), bucket_name="test-bucket")

        key = backend.object_key_for("quarterly report final.pdf")

        # A resource link carrying whitespace is rejected when the key is stored as one, so
        # a file named this way used to fail *after* its bytes were already in the bucket.
        self.assertNotIn(" ", key)
        self.assertTrue(key.endswith("_quarterly_report_final.pdf"))

    def test_a_long_filename_is_cut_to_fit_the_narrowest_column(self):
        backend = BackblazeStorageBackend(client=Mock(), bucket_name="test-bucket")

        key = backend.object_key_for(f"{'n' * 400}.pdf")

        self.assertLessEqual(len(key), 255)
        # The extension survives the cut, so the stored name still says what the file is.
        self.assertTrue(key.endswith(".pdf"))

    def test_a_nameless_upload_still_gets_a_key(self):
        backend = BackblazeStorageBackend(client=Mock(), bucket_name="test-bucket")

        for filename in ("", "   ", "/", None):
            with self.subTest(filename=filename):
                key = backend.object_key_for(filename)
                self.assertTrue(key.startswith("tasks/"))
                self.assertTrue(key.endswith("_attachment"))

    def test_keys_are_unique_per_upload(self):
        backend = BackblazeStorageBackend(client=Mock(), bucket_name="test-bucket")

        self.assertNotEqual(
            backend.object_key_for("report.txt"), backend.object_key_for("report.txt")
        )

    def test_stream_upload_requires_a_bucket(self):
        client = Mock()
        backend = BackblazeStorageBackend(client=client, bucket_name="")

        with self.assertRaisesRegex(
            RuntimeError, "BACKBLAZE_B2_BUCKET_NAME is not configured"
        ):
            backend.upload_stream_to_backblaze(io.BytesIO(b"attachment"), "file.txt")

        client.upload_fileobj.assert_not_called()

    def test_file_upload_removes_local_file_after_success(self):
        client = Mock()
        backend = BackblazeStorageBackend(client=client, bucket_name="test-bucket")
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "upload.txt")
            with open(path, "w", encoding="utf-8") as file_obj:
                file_obj.write("attachment")

            object_key = backend.backblaze_upload(path)

            self.assertEqual(object_key, "upload.txt")
            self.assertFalse(os.path.exists(path))
            client.upload_file.assert_called_once_with(
                Filename=path, Bucket="test-bucket", Key="upload.txt"
            )


if __name__ == "__main__":
    unittest.main()
