import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
import os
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
