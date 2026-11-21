import logging
from fastapi import Request, HTTPException
from fastapi.responses import HTMLResponse
import discord
import requests
import webbrowser
import json
import os
import urllib.parse
from dotenv import load_dotenv
from ..utils.config import (
    DISCORD_CLIENT_ID,
    DISCORD_CLIENT_SECRET,
    DISCORD_AUTHORIZE_ENDPOINT,
    DISCORD_TOKEN_ENDPOINT,
    DISCORD_USER_GUILDS_ENDPOINT,
    CALLBACK_URL,
    ADD_BOT_URL,
    DISCORD_LOGIN_CALLBACK,
    DISCORD_ADD_BOT_CALLBACK,
)
from .database_services import (
    add_temp_discord_servers,
    get_temp_discord_servers,
    update_latest_extraction_time,
    get_latest_extraction_time,
)
from .backblaze_services import backblaze_upload, get_backblaze_url

load_dotenv()
DISCORD_BOT_TOKEN = os.getenv("DISCORD_BOT_TOKEN")
logger = logging.getLogger(__name__)

intents = discord.Intents.default()
intents.guilds = True
intents.members = True
client = discord.Client(intents=intents)


async def start_discord_client():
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
        "scope": "bot identify",
        "permissions": permissions,
        "guild_id": server_id,
        "redirect_uri": DISCORD_ADD_BOT_CALLBACK,
        "response_type": "code",
    }
    # 2. Encode parameters into a URL string
    url_params = urllib.parse.urlencode(params)
    auth_url = f"{DISCORD_AUTHORIZE_ENDPOINT}?{url_params}"

    # 3. Open the link automatically in the user's default browser
    print("Opening the login page in your browser...")
    print(f"If the browser does not open, please visit this URL manually: {auth_url}")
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


async def get_messages(server_id: str):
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
                            backblaze_url = get_backblaze_url(url)
                            attachments.append(backblaze_url)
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

        # update the latest extraction time for the server in the database
        update_latest_extraction_time(server_id)
        return messages_data
    except Exception as e:
        logging.error(f"Error fetching channels: {e}")
        raise HTTPException(status_code=400, detail=str(e))
