from telegram import Update
from telegram.ext import (
    ApplicationBuilder,
    ChatMemberHandler,
    MessageHandler,
    filters,
    ContextTypes,
)
import os
from dotenv import load_dotenv
import json
from .database_services import save_message, save_attachment
from .backblaze_services import backblaze_upload
import logging

logger = logging.getLogger(__name__)
load_dotenv()

BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")

saved_messages = []
if os.path.exists("telegram_messages.json"):
    with open("telegram_messages.json", "r", encoding="utf-8") as f:
        saved_messages = json.load(f)

async def handle_group_message(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    message = update.effective_message
    chat = update.effective_chat

    if message is None or chat is None:
        return

    attachments = []
    if message.photo:
        logger.info(f"message.photo: {message.photo[-1]}")
        attachments.extend(message.photo[-1:])
    elif message.document:
        logger.info(f"message.document: {message.document}")
        attachments.append(message.document)
    elif message.video:
        logger.info(f"message.video: {message.video}")
        attachments.append(message.video)
    elif message.audio:
        logger.info(f"message.audio: {message.audio}")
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
                "file_name": (
                    getattr(attachment, "file_name", None)
                    or f"{chat.title}_{message.message_id}_{message.date:%Y%m%d}"
                ),
            }
            for attachment in attachments
        ],
    }

    saved_messages.append(record)

    for message in saved_messages:
        logger.info(f"Saved message: {message['text']} from user_id: {message['user_id']} in chat_id: {message['chat_id']} at {message['date']}")
        save_message(
            message_id=message["message_id"],
            chat_id=message["chat_id"],
            sender_id=message["user_id"],
            content=message["text"],
            timestamp=message["date"],
        )
    for attachment in saved_messages[-1]["attachments"]:
        print("file_id:", attachment["file_id"])
    for attachment in saved_messages[-1]["attachments"]:
        telegram_file = await context.bot.get_file(attachment["file_id"])

        os.makedirs("attachments", exist_ok=True)

        # Use a filename with an extension when possible.
        extension = ""

        if attachment["file_type"] == "PhotoSize":
            extension = ".jpg"

        file_path = os.path.join("attachments", f"{attachment['file_name']}{extension}")

        await telegram_file.download_to_drive(file_path)

        print(f"Downloaded: {file_path}")

        backblaze_url = backblaze_upload(file_path)
        print(f"Uploaded to Backblaze: {backblaze_url}")
        logger.info(f"Saved attachment for message_id: {message['message_id']} with URL: {backblaze_url}")
        save_attachment(message["message_id"],backblaze_url)        