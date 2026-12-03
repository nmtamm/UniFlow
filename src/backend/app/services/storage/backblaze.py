import os
import uuid
from typing import Optional

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from dotenv import load_dotenv

load_dotenv()


class BackblazeStorageBackend:
    """Encapsulates Backblaze B2 object storage operations."""

    _default_client = boto3.client(
        service_name="s3",
        endpoint_url=os.getenv("BACKBLAZE_R2_ENDPOINT"),
        aws_access_key_id=os.getenv("BACKBLAZE_B2_ACCOUNT_ID"),
        aws_secret_access_key=os.getenv("BACKBLAZE_B2_APPLICATION_KEY"),
        config=Config(signature_version="s3v4"),
    )
    _default_bucket_name = os.getenv("BACKBLAZE_B2_BUCKET_NAME")

    def __init__(self, client=None, bucket_name: Optional[str] = None):
        self.client = client if client is not None else self._default_client
        self.bucket_name = (
            bucket_name if bucket_name is not None else self._default_bucket_name
        )

    def get_backblaze_url(self, object_key: str) -> str:
        return self.client.generate_presigned_url(
            ClientMethod="get_object",
            Params={"Bucket": self.bucket_name, "Key": object_key},
            ExpiresIn=604800,
        )

    def backblaze_upload(self, local_file_path: str):
        try:
            object_key = os.path.basename(local_file_path)
            self.client.upload_file(
                Filename=local_file_path,
                Bucket=self.bucket_name,
                Key=object_key,
            )
            os.remove(local_file_path)
            return object_key
        except ClientError as exc:
            print(f"Logging error: {exc}")

    def upload_stream_to_backblaze(
        self,
        file_obj,
        filename: str,
        content_type: Optional[str] = None,
    ) -> str:
        """Stream a binary file-like object to Backblaze B2 and return its URL."""
        if not self.bucket_name:
            raise RuntimeError("BACKBLAZE_B2_BUCKET_NAME is not configured.")

        safe_name = os.path.basename(filename or "attachment")
        object_key = f"tasks/{uuid.uuid4().hex}_{safe_name}"
        extra_args = {"ContentType": content_type} if content_type else None
        self.client.upload_fileobj(
            Fileobj=file_obj,
            Bucket=self.bucket_name,
            Key=object_key,
            ExtraArgs=extra_args,
        )
        return self.get_backblaze_url(object_key)
