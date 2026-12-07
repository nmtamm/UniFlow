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
from .database_services import replace_cached_telegram_admins
import logging

load_dotenv()
logger = logging.getLogger(__name__)

BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")


async def track_bot_added(update: Update, context: ContextTypes.DEFAULT_TYPE):
    result = update.my_chat_member

    if not result:
        return
    chat = result.chat
    old_status = result.old_chat_member.status
    new_status = result.new_chat_member.status

    if new_status in [
        "member",
        "administrator",
    ]:

        added_by_user = result.from_user
        group_id = chat.id
        group_name = chat.title

        try:
            admins = await context.bot.get_chat_administrators(group_id)
            members = [
                {
                    "user_id": admin.user.id,
                    "user_name": admin.user.full_name,
                    "role": admin.status,
                }
                for admin in admins
                if not admin.user.is_bot
            ]
            replace_cached_telegram_admins(group_id, group_name, members)

        except Exception as e:
            logger.error(
                f"Error fetching administrators for group {group_name} (ID: {group_id}): {e}"
            )
