import os
import re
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

    #: What an object key may cost: ``Temp_Extracted_Task_Resource.url`` is NVARCHAR(255),
    #: the tightest column a key is stored in.
    _KEY_LIMIT = 255
    _KEY_PREFIX = "tasks/"

    def object_key_for(self, filename: str) -> str:
        """The key a file is stored under: unique, path-free, and safe to store as a link.

        Three things constrain it, and a filename that ignores any of them used to break the
        upload *after* the bytes were in the bucket:

        * no directories — a browser may send a path, and only the name belongs in the key;
        * no whitespace — the key is what goes in a resource row, and a resource link is
          rejected if it contains any (``ResourceCreate.validate_link``), so a file named
          "quarterly report.pdf" would fail the task's own validation;
        * at most 255 characters — the narrowest column that holds a key. The extension is
          kept and the stem is cut, so the name stays recognisable.
        """
        safe_name = os.path.basename(filename or "").strip()
        safe_name = re.sub(r"\s+", "_", safe_name) or "attachment"
        prefix = f"{self._KEY_PREFIX}{uuid.uuid4().hex}_"
        stem, extension = os.path.splitext(safe_name)
        room = self._KEY_LIMIT - len(prefix) - len(extension)
        if room < 1:
            # A pathological extension: drop it rather than return a key over the limit.
            return f"{prefix}{safe_name[: self._KEY_LIMIT - len(prefix)]}"
        return f"{prefix}{stem[:room]}{extension}"

    def upload_stream_to_backblaze(
        self,
        file_obj,
        filename: str,
        content_type: Optional[str] = None,
    ) -> str:
        """Stream a binary file-like object to Backblaze B2 and return its **object key**.

        The key, not a URL: it is what gets stored, and ``get_backblaze_url`` signs it for
        display when the attachment is read back.
        """
        if not self.bucket_name:
            raise RuntimeError("BACKBLAZE_B2_BUCKET_NAME is not configured.")

        object_key = self.object_key_for(filename)
        extra_args = {"ContentType": content_type} if content_type else None
        self.client.upload_fileobj(
            Fileobj=file_obj,
            Bucket=self.bucket_name,
            Key=object_key,
            ExtraArgs=extra_args,
        )
        return object_key
