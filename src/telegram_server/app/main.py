from telegram import Update
from telegram.ext import (
    ApplicationBuilder,
    ChatMemberHandler,
    MessageHandler,
    filters,
    ContextTypes,
    CommandHandler,
)

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

import os
import asyncio
import uvicorn
import logging

from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format="%(levelname)s | %(message)s")

BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")

from .services.auth_services import track_bot_added
from .services.message_services import handle_group_message
from .services.commands import (
    setupCommands,
    hello,
    get_chat_info,
    get_tasks,
    get_pending_tasks,
    get_todo_tasks,
    get_in_progress_tasks,
    get_in_review_tasks,
    get_done_tasks,
    get_summary,
    get_summaries,
)

# ==========================================
# 1. TELEGRAM APPLICATION
# ==========================================

telegram_app = (
    ApplicationBuilder()
    .token(BOT_TOKEN)
    .connect_timeout(15.0)
    .read_timeout(15.0)
    .write_timeout(15.0)
    .build()
)

telegram_app.add_handler(
    ChatMemberHandler(track_bot_added, ChatMemberHandler.MY_CHAT_MEMBER)
)

telegram_app.add_handler(CommandHandler("hello", hello))
telegram_app.add_handler(CommandHandler("get_chat_info", get_chat_info))
telegram_app.add_handler(CommandHandler("tasks", get_tasks))
telegram_app.add_handler(CommandHandler("pending_tasks", get_pending_tasks))
telegram_app.add_handler(CommandHandler("to_do_tasks", get_todo_tasks))
telegram_app.add_handler(CommandHandler("in_progress_tasks", get_in_progress_tasks))
telegram_app.add_handler(CommandHandler("in_review_tasks", get_in_review_tasks))
telegram_app.add_handler(CommandHandler("done_tasks", get_done_tasks))
telegram_app.add_handler(CommandHandler("summary", get_summary))
telegram_app.add_handler(CommandHandler("summaries", get_summaries))

telegram_app.add_handler(MessageHandler(filters.ChatType.GROUPS, handle_group_message))


# ==========================================
# 2. FASTAPI APPLICATION
# ==========================================

api = FastAPI(
    title="UniFlow Telegram Service",
    description="Internal API for sending Telegram messages",
    version="1.0.0",
)
api.state.bot = telegram_app.bot


class TelegramMessage(BaseModel):
    chat_id: int
    text: str
    message_thread_id: int | None = None


from .routers import messages_router

# Register the messages router
api.include_router(messages_router.router, prefix="/api")

# ==========================================
# 3. RUN TELEGRAM + FASTAPI CONCURRENTLY
# ==========================================


async def main():

    # Initialize Telegram application
    await telegram_app.initialize()

    # Register bot commands
    await setupCommands(telegram_app)

    # Start Telegram application
    await telegram_app.start()

    # Start receiving Telegram updates
    await telegram_app.updater.start_polling(allowed_updates=Update.ALL_TYPES)

    logger.info("Telegram polling started successfully")

    # Start FastAPI server
    config = uvicorn.Config(api, host="0.0.0.0", port=9000, log_level="info")

    server = uvicorn.Server(config)

    try:
        await server.serve()

    finally:
        logger.info("Shutting down Telegram application")

        await telegram_app.updater.stop()
        await telegram_app.stop()
        await telegram_app.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
