import json
import os
from dotenv import load_dotenv
from telegram import Update
from telegram.ext import (
    Application,
    MessageHandler,
    ContextTypes,
    filters,
)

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
        print("message.photo:", message.photo[-1])
        attachments.extend(message.photo[-1:])
    elif message.document:
        print("message.document:", message.document)
        attachments.append(message.document)
    elif message.video:
        print("message.video:", message.video)
        attachments.append(message.video)
    elif message.audio:
        print("message.audio:", message.audio)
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

    # download attachments and save them to a local folder
    # Download attachments to the local folder.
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
    # Save the updated messages to the JSON file
    with open("telegram_messages.json", "w", encoding="utf-8") as f:
        json.dump(saved_messages, f, ensure_ascii=False, indent=2)


app = Application.builder().token(BOT_TOKEN).build()

app.add_handler(
    MessageHandler(
        filters.ChatType.GROUPS,
        handle_group_message,
    )
)

app.run_polling()
