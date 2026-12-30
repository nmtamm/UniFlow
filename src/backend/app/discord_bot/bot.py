import discord
from discord.ext import commands
import asyncio
import os
import logging

logger = logging.getLogger(__name__)
from .commands.task import (
    get_tasks,
    get_pending_tasks,
    get_todo_tasks,
    get_done_tasks,
    get_in_progress_tasks,
    client,
)
from .commands.summary import get_summary, get_all_summaries

DISCORD_BOT_TOKEN = os.getenv("DISCORD_BOT_TOKEN")


async def start_discord_client():
    token = (os.getenv("DISCORD_BOT_TOKEN") or DISCORD_BOT_TOKEN or "").strip()
    if (os.getenv("DISCORD_MOCK_API_BASE_URL") or "").strip() or not token:
        logger.info("Skipping live Discord Gateway connection (mock mode active or DISCORD_BOT_TOKEN not configured).")
        return
    backoff = 2  # Start with a 2-second wait
    while True:
        try:
            logger.info("Connecting to Discord...")
            await client.start(DISCORD_BOT_TOKEN)
        except discord.LoginFailure:
            # Do not retry if the token itself is invalid
            logger.critical("Invalid DISCORD_BOT_TOKEN. Stopping retries.")
            break
        except asyncio.CancelledError:
            # Allow clean shutdown when FastAPI stops
            logger.info("Discord client task cancelled.")
            break
        except Exception as e:
            logger.error(f"Discord client crashed: {e}. Retrying in {backoff}s...")
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 60)  # Cap retry delay at 60 seconds

            # Reset the client if it was closed during the crash
            if client.is_closed():
                client.clear()
        else:
            # If client.start() exits cleanly without error, break the loop
            break
