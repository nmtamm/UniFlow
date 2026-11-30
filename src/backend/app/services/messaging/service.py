"""Discord and Telegram integration workflows."""

import logging
import os
import urllib.parse

import requests
from dotenv import load_dotenv
from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse

from ...discord_bot.client import client
from ...utils.config import (
    DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_AUTHORIZE_ENDPOINT,
    DISCORD_TOKEN_ENDPOINT, DISCORD_USER_GUILDS_ENDPOINT, CALLBACK_URL,
    ADD_BOT_URL, DISCORD_LOGIN_CALLBACK, DISCORD_ADD_BOT_CALLBACK,
    TELEGRAM_BOT_URL,
)
from ..storage.backblaze import backblaze_upload, get_backblaze_url
from .repository import (
    add_temp_discord_servers, get_temp_discord_servers, get_latest_extraction_time,
    get_telegram_message, get_telegram_attachment,
)

load_dotenv()
logger = logging.getLogger(__name__)

def discord_login(user_id: str):
    params = {
        "client_id": DISCORD_CLIENT_ID,
        "response_type": "code",
        "redirect_uri": DISCORD_LOGIN_CALLBACK,
        "scope": "identify guilds",
        "state": user_id,
    }
    url = DISCORD_AUTHORIZE_ENDPOINT + "?" + urllib.parse.urlencode(params)
    return {"url": url}

def discord_callback(request: Request):

    code = request.query_params.get("code")
    user_id = request.query_params.get("state")
    logger.info(f"Checkpoint")
    if not code:
        return HTMLResponse("""
            <html>
                <body>
                    <h3>Authorization failed.</h3>
                    <script>
                        window.close();
                    </script>
                </body>
            </html>
        """)

    try:
        servers = get_discord_servers(code)

        logger.info(f"Retrieved Discord servers: {servers}")
        logger.info(f"Adding temporary Discord servers for user_id: {user_id}")
        add_temp_discord_servers(servers, user_id)

        return HTMLResponse(f"""
        <!DOCTYPE html>
        <html>
        <head>
            <title>Discord Authorized</title>
        </head>
        <body>
            <h3>Discord authorization successful!</h3>
            <p>Returning you to your application...</p>

            <script>
                window.location.replace("{CALLBACK_URL}");
            </script>
        </body>
        </html>
    """)

    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def get_discord_servers(code: str):
    token_response = requests.post(
        DISCORD_TOKEN_ENDPOINT,
        data={
            "client_id": DISCORD_CLIENT_ID,
            "client_secret": DISCORD_CLIENT_SECRET,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": DISCORD_LOGIN_CALLBACK,
        },
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        timeout=15,
    )

    if token_response.status_code != 200:
        raise Exception(f"Token exchange failed: {token_response.text}")

    access_token = token_response.json()["access_token"]
    guild_response = requests.get(
        DISCORD_USER_GUILDS_ENDPOINT,
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=15,
    )
    if guild_response.status_code != 200:
        raise Exception(f"Guild request failed: {guild_response.text}")

    user_guilds = guild_response.json()
    manageable_guilds = []

    for guild in user_guilds:

        permissions = int(guild.get("permissions", "0"))

        if guild.get("owner") or (permissions & 0x20):
            manageable_guilds.append({"id": guild["id"], "name": guild["name"]})

    return manageable_guilds

def add_bot_to_server(server_id: str):
    # Give the bot administrator permissions
    permissions = 0x08

    # Params
    params = {
        "client_id": DISCORD_CLIENT_ID,
        "scope": "bot identify applications.commands",
        "permissions": permissions,
        "guild_id": server_id,
        "redirect_uri": DISCORD_ADD_BOT_CALLBACK,
        "response_type": "code",
    }
    # 2. Encode parameters into a URL string
    url_params = urllib.parse.urlencode(params)
    auth_url = f"{DISCORD_AUTHORIZE_ENDPOINT}?{url_params}"

    # 3. Open the link automatically in the user's default browser
    return {"url": auth_url}

async def get_members(code: str):
    # Find type of code:
    print(f"Type of code: {type(code)}, Value of code: {code}")
    try:
        if not client.is_ready():
            raise Exception("Discord client is not ready. Please try again later.")

        guild_id = int(code)

        guild = client.get_guild(guild_id)
        logging.info(f"Guild ID: {guild_id}, Guild: {guild}")
        if guild is None:
            raise Exception("Guild not found or not cached.")
        members = []
        async for member in guild.fetch_members(limit=None):
            is_uniflow = False

            for role in member.roles:
                if role.name == "UniFlow":
                    is_uniflow = True
                    break
            if is_uniflow:
                continue

            members.append(
                {
                    "id": str(member.id),
                    "name": member.name,
                    "roles": [
                        role.name for role in member.roles if (role.name != "@everyone")
                    ],
                }
            )
        return members

    except Exception as e:
        logging.error(f"Error fetching members: {e}")
        raise HTTPException(status_code=400, detail=str(e))

def return_servers(user_id: int):
    try:
        servers = get_temp_discord_servers(user_id)
        logging.info(f"Retrieved temporary Discord servers: {servers}")
        return servers
    except FileNotFoundError:
        return []

def addbot_callback(request: Request):
    server_id = request.query_params.get("guild_id")
    url = f"{ADD_BOT_URL}&server_id={server_id}"
    logging.info(f"Discord Callback: Checkpoint")
    try:
        return HTMLResponse(f"""
        <!DOCTYPE html>
        <html>
        <head>
            <title>Discord Authorized</title>
        </head>
        <body>
            <h3>Discord authorization successful!</h3>
            <p>Returning you to your application...</p>

            <script>
                window.location.replace("{url}");
            </script>
        </body>
        </html>
    """)

    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

async def get_discord_messages(server_id: str):
    try:
        if not client.is_ready():
            raise Exception("Discord client is not ready. Please try again later.")

        guild = client.get_guild(int(server_id))
        if guild is None:
            raise Exception("Guild not found or not cached.")

        latest_extraction_time = get_latest_extraction_time(server_id)
        if not latest_extraction_time:
            logging.info(
                f"No previous extraction time found for server {server_id}. Fetching all messages."
            )

        messages_data = []
        for channel in guild.text_channels:
            logging.info(f"Channel: {channel.name}, ID: {channel.id}")
            refined_channel = client.get_channel(channel.id)
            if refined_channel is None:
                logging.warning(f"Channel {channel.name} not found or not cached.")
                continue
            try:
                async for message in refined_channel.history(
                    limit=None, oldest_first=True
                ):
                    # Check if the message is newer than the latest extraction time
                    if latest_extraction_time:
                        message_time = message.created_at.isoformat()
                        if message_time <= latest_extraction_time:
                            continue  # Skip this message

                    os.makedirs("attachments", exist_ok=True)
                    raw_attachments = [
                        attachment.url for attachment in message.attachments
                    ]
                    attachments = []
                    for index, attachment in enumerate(raw_attachments):
                        # Go to the attachment URL and download the file
                        response = requests.get(attachment)
                        if response.status_code == 200:
                            filename = os.path.basename(attachment).split("?")[0]

                            # Get the file extension from the URL if it exists
                            extension = os.path.splitext(filename)[1]

                            refined_filename = f"attachments/{channel.id}_{message.id}_{index}{extension}"

                            logger.info(f"Downloading attachment: {refined_filename}")

                            with open(refined_filename, "wb") as f:
                                f.write(response.content)
                            # Upload to Backblaze and get the URL
                            url = backblaze_upload(refined_filename)
                            # backblaze_url = get_backblaze_url(url)

                            # Currently, only save the file name to the database, when get the Task out, generate the public url
                            attachments.append(url)
                    messages_data.append(
                        {
                            "message_id": str(message.id),
                            "sender_id": str(message.author.id),
                            "content": message.content,
                            "timestamp": message.created_at.isoformat(),
                            "attachments": attachments,
                        }
                    )
            except Exception as e:
                logging.error(
                    f"Error fetching messages from channel {channel.name}: {e}"
                )
                continue

        
        return messages_data
    except Exception as e:
        logging.error(f"Error fetching channels: {e}")
        raise HTTPException(status_code=400, detail=str(e))

def add_bot():
    try:
        url = TELEGRAM_BOT_URL
        return {"url": url}
    except Exception as e:
        logger.error(f"Error generating Telegram bot URL: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")

def get_telegram_messages(chat_id: int):
    try:
        latest_extraction_time = get_latest_extraction_time(chat_id)
        if not latest_extraction_time:
            logger.info(f"No extraction time found for chat_id: {chat_id}")

        messages = get_telegram_message(chat_id)

        # Check if messages is newer than the latest extraction time
        if latest_extraction_time and messages:
            messages = [
                message
                for message in messages
                if message["timestamp"] > latest_extraction_time
            ]

        if messages is None:
            logger.info(f"No message found for chat_id: {chat_id}")
            raise HTTPException(status_code=404, detail="Message not found")
        for message in messages:
            attachments = get_telegram_attachment(message["id"])
            if attachments:
                refined_attachments = []
                for attachment in attachments:
                    backblaze_url = get_backblaze_url(attachment)
                    refined_attachments.append(backblaze_url)
                message["attachments"] = refined_attachments
            else:
                message["attachments"] = None
        return messages
    except Exception as e:
        logger.error(f"Error retrieving message for chat_id {chat_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")
