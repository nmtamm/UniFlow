from fastapi import APIRouter
from google import genai
from .database_services import (
    get_server_platform,
    get_project_sprints,
    get_project_purposes,
)
from .discord_services import get_messages as get_discord_messages
from .telegram_services import get_messages as get_telegram_messages
from .gemini_services import extract_task as gemini_extract_task
import json

router = APIRouter()


async def auto_extract_task(client: genai.Client, server_id: str):
    # Step 1: Get the platform of the server
    platform = get_server_platform(server_id)

    if platform is None:
        raise ValueError(f"Server with ID {server_id} not found.")

    # Step 2: Get messages
    if platform == "Discord":
        messages = await get_discord_messages(server_id)
    elif platform == "Telegram":
        message = get_telegram_messages(server_id)

    # Step 3: Get sprint of the server
    sprints = get_project_sprints(server_id)

    # Step 4: Get purpose of the server
    purposes = get_project_purposes(server_id)

    # Step 5: Call the Gemini API to extract tasks
    tasks = gemini_extract_task(client, purposes, sprints, messages)

    if tasks is None:
        raise ValueError("Failed to extract tasks from Gemini API.")
    return tasks
