import logging
import asyncio

from typing import Any

# Import all necessary services
from .service import ProjectService

# Import all necessary SSE manager
from .see_manager import summary_status_sse_manager, extraction_status_sse_manager

logger = logging.getLogger(__name__)


async def handle_project_event(events, project_scheduler):
    for event in events:

        project_id = event["project_id"]
        operation = event["operation"]

        logger.info(
            "Processing project event: %s | Project ID: %s", operation, project_id
        )

        if operation == "DELETE":

            project_scheduler.remove_project(project_id)

            logger.info("Removed scheduler jobs for project %s", project_id)

            continue

        project = await ProjectService().get_project(project_id)

        if project is None:
            project_scheduler.remove_project(project_id)
            continue

        project_scheduler.update_project(project)

        logger.info("Updated scheduler jobs for project %s", project_id)


async def handle_summarization_status_event(event: dict[str, Any]) -> None:
    project_id = event.get("project_id")
    summarization_status = event.get("summarization_status")

    logger.info(
        "Processing summarization status event: %s | Project ID: %s",
        summarization_status,
        project_id,
    )

    status_handlers = {
        "idle": "summary-status-idle",
        "processing": "summary-status-processing",
        "failed": "summary-status-failed",
        "completed": "summary-status-completed",
    }

    if project_id is None:
        logger.warning("Summarization status event missing project_id: %s", event)
        return

    if summarization_status not in status_handlers:
        logger.warning(
            "Unknown summarization_status '%s' for project_id %s",
            summarization_status,
            project_id,
        )
        return

    # Get all project members for this project
    project_members = await ProjectService().get_project_members(int(project_id))

    for member in project_members:
        user_id = member["user_id"]
        await summary_status_sse_manager.publish(
            user_id=user_id, project_id=int(project_id), status=summarization_status
        )


async def handle_extraction_status_event(event: dict[str, Any]) -> None:
    project_id = event.get("project_id")
    extraction_status = event.get("extraction_status")

    logger.info(
        "Processing extraction status event: %s | Project ID: %s",
        extraction_status,
        project_id,
    )

    status_handlers = {
        "idle": "extraction-status-idle",
        "processing": "extraction-status-processing",
        "failed": "extraction-status-failed",
        "completed": "extraction-status-completed",
    }

    if project_id is None:
        logger.warning("extraction status event missing project_id: %s", event)
        return

    if extraction_status not in status_handlers:
        logger.warning(
            "Unknown extraction_status '%s' for project_id %s",
            extraction_status,
            project_id,
        )
        return

    # Get all project members for this project
    project_members = await ProjectService().get_project_members(int(project_id))

    for member in project_members:
        user_id = member["user_id"]
        await extraction_status_sse_manager.publish(
            user_id=user_id, project_id=int(project_id), status=extraction_status
        )
