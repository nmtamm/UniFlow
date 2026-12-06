import asyncio
import logging
from typing import Any

from .service import NotificationService
from ..projects.service import ProjectService
from .sse_manager import notification_sse_manager
from ...discord_bot.commands.messaging import send_message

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

    logger.info(
        "Notification %s signals sent to users: %s",
        notification_id,
        user_ids,
    )

    if project_id is None:
        logger.warning("Notification event missing project_id: %s", event)
        return

    # Get all project members to send the notification message to
    platform = ProjectService().get_project(project_id).platform
    server_id = ProjectService().get_project(project_id).server_id
    project_members = ProjectService().get_project_members(project_id)
    for member in project_members:
        if member["user_id"] in user_ids:
            messaging_account_id = member["messaging_account_id"]
            username = member["username"]
            private_channel_id = member["private_channel_id"]
            # Discord:
            if platform == "Discord":
                await notify_task_assigned(
                    server_id=server_id,
                    messaging_account_id=messaging_account_id,
                    username=username,
                    content=content,
                    user_id=member["user_id"],
                    project_id=project_id,
                    private_channel_id=private_channel_id,
                )


async def notify_task_assigned(
    server_id: str,
    messaging_account_id: str,
    username: str,
    content: str,
    user_id: int,
    project_id: int,
    private_channel_id: str | None = None,
):
    await send_message(
        server_id=server_id,
        project_id=project_id,
        messaging_account_id=messaging_account_id,
        username=username,
        message=content,
        user_id=user_id,
        private_channel_id=private_channel_id,
    )
