from telegram import Update, BotCommand
from telegram.ext import CommandHandler, ContextTypes
import requests
from ..utils.config import BACKEND_URL
import logging
from datetime import datetime
import asyncio

logger = logging.getLogger(__name__)


async def setupCommands(application):
    commands = [
        BotCommand("hello", "Say hello to the bot"),
        BotCommand("get_chat_info", "Get information about the current chat"),
        BotCommand("tasks", "Get all of your tasks in this project"),
        BotCommand("pending_tasks", "Get all of your pending tasks in this project"),
        BotCommand("to_do_tasks", "Get all of your to-do tasks in this project"),
        BotCommand(
            "in_progress_tasks", "Get all of your in-progress tasks in this project"
        ),
        BotCommand(
            "in_review_tasks", "Get all of your in-review tasks in this project"
        ),
        BotCommand("done_tasks", "Get all of your done tasks in this project"),
        BotCommand("summary", "Get a specific summary of the project"),
        BotCommand("summaries", "Get all summaries of the project"),
    ]
    await application.bot.set_my_commands(commands)


async def hello(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    await update.message.reply_text(
        "Hello! I'm your friendly bot. How can I assist you today?"
    )


async def get_chat_info(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    await update.message.reply_text(
        f"Chat ID: {str(update.effective_chat.id)}\n"
        f"Chat Type: {str(update.effective_chat.type)}\n"
        f"Chat Title: {str(update.effective_chat.title)}\n"
    )


async def get_tasks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)
    status = None

    if len(context.args) > 0:
        status = context.args[0]

    # Send a GET request to the backend API to get tasks
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
    }
    response = requests.get(f"{BACKEND_URL}/tasks", params=params)

    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve tasks. Please try again later."
        )


async def get_pending_tasks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    # Send a GET request to the backend API to get pending tasks
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
        "status": "pending-accept",
    }
    response = requests.get(f"{BACKEND_URL}/tasks", params=params)

    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve pending tasks. Please try again later."
        )


async def get_todo_tasks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    # Send a GET request to the backend API to get to-do tasks
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
        "status": "to-do",
    }
    response = requests.get(f"{BACKEND_URL}/tasks", params=params)

    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve to-do tasks. Please try again later."
        )


async def get_in_progress_tasks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    # Send a GET request to the backend API to get in-progress tasks
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
        "status": "on-going",
    }
    response = requests.get(f"{BACKEND_URL}/tasks", params=params)

    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve in-progress tasks. Please try again later."
        )


async def get_in_review_tasks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    # Send a GET request to the backend API to get in-review tasks
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
        "status": "in-review",
    }
    response = requests.get(f"{BACKEND_URL}/tasks", params=params)

    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve in-review tasks. Please try again later."
        )


async def get_done_tasks(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    # Send a GET request to the backend API to get done tasks
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
        "status": "done",
    }
    response = requests.get(f"{BACKEND_URL}/tasks", params=params)

    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve done tasks. Please try again later."
        )


def _fetch_checkpoints(server_id: str, messaging_account_id: str):
    params = {
        "server_id": server_id,
        "messaging_account_id": messaging_account_id,
    }
    return requests.get(f"{BACKEND_URL}/summaries", params=params)


# 1. Matches Discord's /summaries (lists all summary numbers & timestamps)
async def get_summaries(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    response = await asyncio.to_thread(
        _fetch_checkpoints, server_id, messaging_account_id
    )

    if response.status_code != 200:
        await update.message.reply_text(
            "Failed to retrieve summaries. Please try again later."
        )
        return

    checkpoints = response.json()
    if not checkpoints:
        await update.message.reply_text("No summaries available for this project.")
        return

    response_message = "Summaries:\n"
    for i, summary in enumerate(checkpoints, start=1):
        dt = datetime.fromisoformat(summary["checkpoint"])
        local_time = dt.astimezone().strftime("%d/%m/%Y %H:%M:%S")
        response_message += f"{i}. {local_time}\n"

    await update.message.reply_text(response_message)


# 2. Matches Discord's /summary <number> (usage in Telegram: /summary 1)
async def get_summary(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
):
    server_id = str(update.effective_chat.id)
    messaging_account_id = str(update.effective_user.id)

    if not context.args or not context.args[0].isdigit():
        await update.message.reply_text(
            "Please provide a valid summary number. Example: /summary 1"
        )
        return

    summary_number = int(context.args[0])
    response = await asyncio.to_thread(
        _fetch_checkpoints, server_id, messaging_account_id
    )

    if response.status_code != 200:
        await update.message.reply_text(
            "Failed to retrieve summaries. Please try again later."
        )
        return

    checkpoints = response.json()
    if not checkpoints:
        await update.message.reply_text("No summaries available for this project.")
        return

    if summary_number < 1 or summary_number > len(checkpoints):
        await update.message.reply_text(
            f"Invalid summary number. Please choose a number between 1 and {len(checkpoints)}."
        )
        return

    summary = checkpoints[summary_number - 1]
    dt = datetime.fromisoformat(summary["checkpoint"])
    local_time = dt.astimezone().strftime("%d/%m/%Y %H:%M:%S")

    await update.message.reply_text(
        f"Summary {summary_number}: {local_time}\n{summary['summary']}"
    )
