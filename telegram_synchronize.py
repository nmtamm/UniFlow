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

    record = {
        "chat_id": chat.id,
        "chat_title": chat.title,
        "message_id": message.message_id,
        "user_id": (message.from_user.id if message.from_user else None),
        "text": message.text or message.caption or "",
        "date": message.date.isoformat(),
    }

    saved_messages.append(record)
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
