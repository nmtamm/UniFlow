import logging
from fastapi import Request, HTTPException
from fastapi.responses import HTMLResponse
import requests
import os
from dotenv import load_dotenv
from ..utils.config import (
    TELEGRAM_BOT_URL,
)
from .database_services import (
    get_telegram_message,
    get_telegram_attachment,
    get_latest_extraction_time,
    update_latest_extraction_time,
)
from .backblaze_services import get_backblaze_url
import json

load_dotenv()
logger = logging.getLogger(__name__)


def add_bot():
    try:
        url = TELEGRAM_BOT_URL
        return {"url": url}
    except Exception as e:
        logger.error(f"Error generating Telegram bot URL: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


def get_messages(chat_id: int):
    try:
        latest_extraction_time = get_latest_extraction_time(chat_id)
        if not latest_extraction_time:
            logger.info(f"No extraction time found for chat_id: {chat_id}")

        messages = get_telegram_message(chat_id)

        # Check if messages is newer than the latest extraction time
        if latest_extraction_time and messages:
            messages = [
                message
                for message in messages
                if message["timestamp"] > latest_extraction_time
            ]

        if messages is None:
            logger.info(f"No message found for chat_id: {chat_id}")
            raise HTTPException(status_code=404, detail="Message not found")
        for message in messages:
            attachments = get_telegram_attachment(message["id"])
            if attachments:
                refined_attachments = []
                for attachment in attachments:
                    backblaze_url = get_backblaze_url(attachment)
                    refined_attachments.append(backblaze_url)
                message["attachments"] = refined_attachments
            else:
                message["attachments"] = None
        logger.info(f"Retrieved messages for chat_id {chat_id}: {messages}")

        # Update the latest extraction time to the current time after retrieving messages
        if messages:
            update_latest_extraction_time(chat_id)
        return messages
    except Exception as e:
        logger.error(f"Error retrieving message for chat_id {chat_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")
