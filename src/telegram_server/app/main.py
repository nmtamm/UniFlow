from telegram import Update
from telegram.ext import (
    ApplicationBuilder,
    ChatMemberHandler,
    MessageHandler,
    filters,
    ContextTypes,
    CommandHandler,
)
import os
from dotenv import load_dotenv
import uvicorn
import logging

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
)

app = ApplicationBuilder().token(BOT_TOKEN).post_init(setupCommands).build()

app.add_handler(ChatMemberHandler(track_bot_added, ChatMemberHandler.MY_CHAT_MEMBER))

app.add_handler(
    CommandHandler(
        "hello",
        hello,
    )
)

app.add_handler(
    CommandHandler(
        "get_chat_info",
        get_chat_info,
    )
)
app.add_handler(
    CommandHandler(
        "tasks",
        get_tasks,
    )
)
app.add_handler(
    CommandHandler(
        "pending_tasks",
        get_pending_tasks,
    )
)
app.add_handler(
    CommandHandler(
        "to_do_tasks",
        get_todo_tasks,
    )
)
app.add_handler(
    CommandHandler(
        "in_progress_tasks",
        get_in_progress_tasks,
    )
)
app.add_handler(
    CommandHandler(
        "in_review_tasks",
        get_in_review_tasks,
    )
)
app.add_handler(
    CommandHandler(
        "done_tasks",
        get_done_tasks,
    )
)
app.add_handler(
    MessageHandler(
        filters.ChatType.GROUPS,
        handle_group_message,
    )
)

app.run_polling(allowed_updates=Update.ALL_TYPES)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=9000)
