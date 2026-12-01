import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
import os
from typing import Optional
from dotenv import load_dotenv

load_dotenv()
import logging

logger = logging.getLogger(__name__)

# 1. Configure the R2 / S3 Client
s3_client = boto3.client(
    service_name="s3",
    # Replace with your specific B2 region endpoint (found on your B2 bucket page)
    endpoint_url=os.getenv("BACKBLAZE_R2_ENDPOINT"),
    aws_access_key_id=os.getenv("BACKBLAZE_B2_ACCOUNT_ID"),
    aws_secret_access_key=os.getenv("BACKBLAZE_B2_APPLICATION_KEY"),
    config=Config(signature_version="s3v4"),
)

# The rest of your upload_file code works exactly the same!

bucket_name = os.getenv("BACKBLAZE_B2_BUCKET_NAME")


def get_backblaze_url(r2_object_key: str):
    logger.info(f"Generating presigned URL for {r2_object_key} in bucket {bucket_name}")
    url = s3_client.generate_presigned_url(
        ClientMethod="get_object",
        Params={"Bucket": bucket_name, "Key": r2_object_key},
        ExpiresIn=604800,
    )
    logger.info(f"Generated presigned URL for {r2_object_key}: {url}")
    return url


def backblaze_upload(local_file_path: str):
    try:
        r2_object_key = os.path.basename(local_file_path)
        s3_client.upload_file(
            Filename=local_file_path, Bucket=bucket_name, Key=r2_object_key
        )

        # Delete the local file after successful upload
        os.remove(local_file_path)
        logger.info(
            f"Success: {local_file_path} uploaded to {bucket_name}/{r2_object_key} and local file deleted."
        )

        return r2_object_key
    except ClientError as e:
        print(f"Logging error: {e}")


def upload_stream_to_backblaze(file_obj, filename: str, content_type: Optional[str] = None) -> str:
    """Stream a binary file-like object to Backblaze B2 and return its download URL."""
    import uuid

    if not bucket_name:
        raise RuntimeError("BACKBLAZE_B2_BUCKET_NAME is not configured.")

    safe_name = os.path.basename(filename or "attachment")
    object_key = f"tasks/{uuid.uuid4().hex}_{safe_name}"
    extra_args = {"ContentType": content_type} if content_type else None
    s3_client.upload_fileobj(
        Fileobj=file_obj,
        Bucket=bucket_name,
        Key=object_key,
        ExtraArgs=extra_args,
    )
    return get_backblaze_url(object_key)
