from telegram import Update, BotCommand
from telegram.ext import CommandHandler, ContextTypes
import requests
from ..utils.config import BACKEND_URL
import logging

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

    logger.info(f"Response from backend: {response.status_code} - {response.text}")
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

    logger.info(f"Response from backend: {response.status_code} - {response.text}")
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

    logger.info(f"Response from backend: {response.status_code} - {response.text}")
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

    logger.info(f"Response from backend: {response.status_code} - {response.text}")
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

    logger.info(f"Response from backend: {response.status_code} - {response.text}")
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

    logger.info(f"Response from backend: {response.status_code} - {response.text}")
    if response.status_code == 200:
        tasks_info = response.json()
        await update.message.reply_text(tasks_info)
    else:
        await update.message.reply_text(
            "Failed to retrieve done tasks. Please try again later."
        )
