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
from .database_services import save_project_member
import logging

load_dotenv()
logger = logging.getLogger(__name__)

BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")

async def track_bot_added(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE
):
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

        logger.info(f"Bot added to group: {group_name} (ID: {group_id}) by user: {added_by_user.full_name} (ID: {added_by_user.id}, username: {added_by_user.username})")

        try:
            admins = await context.bot.get_chat_administrators(group_id)

            logger.info(f"Administrators in group {group_name} (ID: {group_id}):")
            for admin in admins:
                logger.info(f"- {admin.user.full_name} (ID: {admin.user.id}, username: {admin.user.username}, status: {admin.status})")     
                save_project_member(group_id, group_name, admin.user.id, admin.user.full_name, admin.status)

        except Exception as e:
            logger.error(f"Error fetching administrators for group {group_name} (ID: {group_id}): {e}")