from telegram import Update, Bot
from telegram.ext import ContextTypes
import os
from dotenv import load_dotenv
import json
from .database_services import save_message, save_attachment
from .backblaze_services import backblaze_upload
import logging
import asyncio
import requests
from ..utils.config import BACKEND_URL

logger = logging.getLogger(__name__)
load_dotenv()

BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")


async def handle_group_message(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    message = update.effective_message
    chat = update.effective_chat

    if message is None or chat is None:
        return

    # Handle group migration (when a group is upgraded to a supergroup)
    if message.migrate_to_chat_id:
        old_id = str(chat.id)
        new_id = str(message.migrate_to_chat_id)
        logger.info(f"Group '{chat.title}' migrated from {old_id} to {new_id}")

        def notify_backend():
            return requests.post(
                f"{BACKEND_URL}/projects/update-server-id",
                json={"old_server_id": old_id, "new_server_id": new_id},
                timeout=10,
            )

        try:
            response = await asyncio.to_thread(notify_backend)
            if response.status_code != 200:
                logger.error(
                    f"Failed to notify backend about group migration: {response.text}"
                )
        except requests.RequestException as exc:
            logger.error(f"Error notifying backend about group migration: {exc}")
        return

    attachments = []
    if message.photo:
        attachments.extend(message.photo[-1:])
    elif message.document:
        attachments.append(message.document)
    elif message.video:
        attachments.append(message.video)
    elif message.audio:
        attachments.append(message.audio)

    record = {
        "chat_id": chat.id,
        "chat_title": chat.title,
        "message_id": message.message_id,
        "user_id": (message.from_user.id if message.from_user else None),
        "text": message.text or message.caption or "",
        "date": message.date.isoformat(),
        "attachments": [
            {
                "file_id": attachment.file_id,
                "file_unique_id": attachment.file_unique_id,
                "file_type": attachment.__class__.__name__,
                "file_name": (f"{chat.id}_{message.message_id}_{index}"),
            }
            for index, attachment in enumerate(attachments)
        ],
    }

    # Save only the new message instead of re-saving all historical messages
    await asyncio.to_thread(
        save_message,
        message_id=record["message_id"],
        chat_id=record["chat_id"],
        sender_id=record["user_id"],
        content=record["text"],
        timestamp=record["date"],
    )

    for attachment in record["attachments"]:
        logger.info(f"Processing attachment file_id: {attachment['file_id']}")
        telegram_file = await context.bot.get_file(attachment["file_id"])

        os.makedirs("attachments", exist_ok=True)
        extension = ".jpg" if attachment["file_type"] == "PhotoSize" else ""
        file_path = os.path.join("attachments", f"{attachment['file_name']}{extension}")

        await telegram_file.download_to_drive(file_path)
        logger.info(f"Downloaded: {file_path}")

        backblaze_url = await asyncio.to_thread(backblaze_upload, file_path)
        logger.info(f"Uploaded to Backblaze: {backblaze_url}")
        await asyncio.to_thread(save_attachment, record["message_id"], backblaze_url)


async def create_topic(bot: Bot, chat_id: int, topic_name: str):
    topic = await bot.create_forum_topic(chat_id=chat_id, name=topic_name)
    return topic.message_thread_id
