import asyncio
import logging
import requests

from typing import Any

# Import all necessary services
from .service import NotificationService
from ..projects.service import ProjectService
from ..messaging.service import MessagingService

# Import all necessary SSE manager
from .sse_manager import notification_sse_manager

logger = logging.getLogger(__name__)


async def handle_notification_event(event: dict[str, Any]) -> None:
    notification_id = event.get("notification_id")
    project_id = event.get("project_id")
    content = event.get("content")

    if notification_id is None:
        logger.warning("Notification event missing notification_id: %s", event)
        return

    logger.info("Processing notification_id: %s", notification_id)

    # Retrieve all recipients of this notification.
    user_ids = await asyncio.to_thread(
        NotificationService().get_notification_recipient_ids,
        notification_id,
    )

    if not user_ids:
        logger.warning(
            "No recipients found for notification_id: %s",
            notification_id,
        )
        return

    for user_id in user_ids:
        await notification_sse_manager.publish(user_id)

    if event.get("event") == "project_invitation":
        return

    logger.info(
        "Notification %s signals sent to users: %s",
        notification_id,
        user_ids,
    )

    if project_id is None:
        logger.warning("Notification event missing project_id: %s", event)
        return

    # Get all project members to send the notification message to
    project = await ProjectService().get_project(project_id)
    if project is None:
        logger.warning(
            "Project with ID %s not found for notification_id: %s",
            project_id,
            notification_id,
        )
        return

    platform = project.platform
    server_id = project.server_id
    project_members = await ProjectService().get_project_members(project_id)
    for member in project_members:
        if member["user_id"] in user_ids:
            messaging_account_id = member["messaging_account_id"]
            username = member["username"]
            private_channel_id = member["private_channel_id"]
            await MessagingService().notify_task_assigned(
                server_id=server_id,
                messaging_account_id=messaging_account_id,
                username=username,
                content=content,
                user_id=member["user_id"],
                project_id=project_id,
                private_channel_id=private_channel_id,
                platform=platform,
            )
