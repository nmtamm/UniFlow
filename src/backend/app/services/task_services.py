from fastapi import APIRouter
from google import genai
from .database_services import (
    get_server_platform,
    get_project_sprints,
    get_project_purposes,
    save_extracted_task,
    save_extracted_task_resource,
    get_project_id,
)
from .discord_services import get_messages as get_discord_messages
from .telegram_services import get_messages as get_telegram_messages
from .gemini_services import extract_task as gemini_extract_task
import json
import logging

logger = logging.getLogger(__name__)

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

    if tasks.no_task_reason is not None:
        logger.info(f"No tasks extracted: {tasks.no_task_reason}")
        return None

    refined_tasks = tasks.tasks if tasks.tasks else []
    if not refined_tasks:
        raise ValueError("No tasks extracted from Gemini API.")

    project_id = get_project_id(server_id)
    if project_id is None:
        raise ValueError(f"Project ID for server {server_id} not found.")

    # Step 6: Save the extracted tasks to the database
    for task in refined_tasks:
        save_extracted_task(task, project_id)
