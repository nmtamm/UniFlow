import io
import os
import tempfile
import unittest
from unittest.mock import Mock

from app.services.storage.backblaze import BackblazeStorageBackend


class BackblazeStorageBackendTests(unittest.TestCase):
    def test_stream_upload_uses_instance_client_and_bucket(self):
        client = Mock()
        client.generate_presigned_url.return_value = "https://example.test/download"
        file_obj = io.BytesIO(b"attachment")
        backend = BackblazeStorageBackend(client=client, bucket_name="test-bucket")

        url = backend.upload_stream_to_backblaze(
            file_obj, "../report.txt", "text/plain"
        )

        self.assertEqual(url, "https://example.test/download")
        upload = client.upload_fileobj.call_args.kwargs
        self.assertIs(upload["Fileobj"], file_obj)
        self.assertEqual(upload["Bucket"], "test-bucket")
        self.assertEqual(upload["ExtraArgs"], {"ContentType": "text/plain"})
        self.assertTrue(upload["Key"].startswith("tasks/"))
        self.assertTrue(upload["Key"].endswith("_report.txt"))
        client.generate_presigned_url.assert_called_once_with(
            ClientMethod="get_object",
            Params={"Bucket": "test-bucket", "Key": upload["Key"]},
            ExpiresIn=604800,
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
