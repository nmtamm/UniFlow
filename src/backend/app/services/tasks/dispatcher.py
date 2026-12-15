import asyncio
import logging
import requests

from typing import Any

# Import all necessary services
from ..projects.service import ProjectService

# Import all necessary SSE manager
from .sse_manager import task_sse_manager

logger = logging.getLogger(__name__)


async def handle_task_event(event: dict[str, Any]) -> None:
    task_id = event.get("task_id")
    project_id = event.get("project_id")
    content = event.get("content")

    if task_id is None:
        logger.warning("Received task event without task_id: %s", event)
        return

    logger.info(
        "Received task event for task_id: %s, project_id: %s, content: %s",
        task_id,
        project_id,
        content,
    )

    # Retrieve all recipients of this task.
    user_ids = await ProjectService().get_project_member_ids(project_id)

    if not user_ids:
        logger.warning(
            "No recipients found for task_id: %s",
            task_id,
        )
        return

    for user_id in user_ids:
        await task_sse_manager.publish(user_id)
