import re
import discord

from ...discord_bot.client import client
from ...services.projects.service import ProjectService
import logging

logger = logging.getLogger(__name__)


async def create_channel(
    server_id: str,
    messaging_account_id: str,
    username: str,
    user_id: int,
    project_id: int,
) -> discord.TextChannel:

    guild = client.get_guild(int(server_id))

    if guild is None:
        raise ValueError(f"Discord server {server_id} not found.")

    # Identify the channel using its topic.
    channel_topic = (
        f"Private channel for UniFlow notifications for account {messaging_account_id}"
    )

    channel = await guild.create_text_channel(
        name=username,
        topic=channel_topic,
        reason="UniFlow notification channel creation",
    )
    await ProjectService().update_private_channel_id(
        user_id=user_id, project_id=project_id, private_channel_id=str(channel.id)
    )
    return channel


async def send_discord_message(
    server_id: str,
    project_id: int,
    messaging_account_id: str,
    username: str,
    user_id: int,
    message: str,
    private_channel_id: str | None = None,
):
    if not private_channel_id:
        channel = await create_channel(
            server_id=server_id,
            messaging_account_id=messaging_account_id,
            username=username,
            user_id=user_id,
            project_id=project_id,
        )
    else:
        guild = client.get_guild(int(server_id))
        if guild is None:
            raise ValueError(f"Discord server {server_id} not found.")

        channel = guild.get_channel(int(private_channel_id))
        if channel is None:
            raise ValueError(
                f"Private channel with ID {private_channel_id} not found in server {server_id}."
            )
    await channel.send(message)
