"""Discord and Telegram integration workflows."""

import asyncio
import logging
import os
import urllib.parse
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any, Optional, Protocol

import requests
import asyncio

from typing import Any, Optional, Protocol
from dotenv import load_dotenv
from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse

# Import all necessary services
from ..database_services import DatabaseServices
from ..external_services import ExternalServices

from ...discord_bot.client import client
from ...discord_bot.commands.messaging import send_discord_message

# Import utilities
from ...utils.config import (
    ADD_BOT_URL,
    CALLBACK_URL,
    DISCORD_ADD_BOT_CALLBACK,
    DISCORD_AUTHORIZE_ENDPOINT,
    DISCORD_CLIENT_ID,
    DISCORD_CLIENT_SECRET,
    DISCORD_LOGIN_CALLBACK,
    DISCORD_TOKEN_ENDPOINT,
    DISCORD_USER_GUILDS_ENDPOINT,
    TELEGRAM_BOT_URL,
    TELEGRAM_BOT_SERVER_URL,
)

load_dotenv()
logger = logging.getLogger(__name__)


class MessagingBackend(Protocol):
    """Persistence operations required by messaging workflows."""

    def get_telegram_chat(self, payload_token: str) -> Optional[dict[str, Any]]: ...

    def add_temp_discord_servers(
        self, servers: list[dict[str, Any]], user_id: int
    ) -> None: ...

    def get_temp_discord_servers(
        self, user_id: int
    ) -> Optional[list[dict[str, str]]]: ...

    def get_telegram_message(self, chat_id: int) -> Optional[list[dict[str, Any]]]: ...

    def get_telegram_attachment(self, message_id: int) -> Optional[list[str]]: ...

    def delete_temp_discord_servers(self, user_id: int) -> Optional[bool]: ...

    def delete_temp_telegram_groups(self, chat_id: str) -> Optional[bool]: ...

    def get_latestTimestamp(self, server_id: str) -> Optional[str]: ...

    def get_user_id(self, social_account_id: str, server_id: str) -> Optional[int]: ...


class MessagingService:
    """Coordinates Discord and Telegram workflows through a persistence backend."""

    def __init__(
        self,
        backend: Optional[MessagingBackend] = None,
    ):
        self.database_services = DatabaseServices()
        self.backend = (
            backend if backend is not None else self.database_services.messaging
        )
        self.external_services = ExternalServices()

    def discord_login(self, user_id: str):
        params = {
            "client_id": DISCORD_CLIENT_ID,
            "response_type": "code",
            "redirect_uri": DISCORD_LOGIN_CALLBACK,
            "scope": "identify guilds",
            "state": user_id,
        }
        url = DISCORD_AUTHORIZE_ENDPOINT + "?" + urllib.parse.urlencode(params)
        return {"url": url}

    async def discord_callback(self, request: Request):
        code = request.query_params.get("code")
        user_id = request.query_params.get("state")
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
            servers = self.get_discord_servers(code)
            await asyncio.to_thread(
                self.backend.add_temp_discord_servers, servers, user_id
            )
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

    def get_discord_servers(self, code: str):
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

        manageable_guilds = []
        for guild in guild_response.json():
            permissions = int(guild.get("permissions", "0"))
            if guild.get("owner") or (permissions & 0x20):
                manageable_guilds.append({"id": guild["id"], "name": guild["name"]})
        return manageable_guilds

    def add_bot_to_server(self, server_id: str):
        params = {
            "client_id": DISCORD_CLIENT_ID,
            "scope": "bot identify applications.commands",
            "permissions": 0x08,
            "guild_id": server_id,
            "redirect_uri": DISCORD_ADD_BOT_CALLBACK,
            "response_type": "code",
        }
        url_params = urllib.parse.urlencode(params)
        return {"url": f"{DISCORD_AUTHORIZE_ENDPOINT}?{url_params}"}

    async def get_members(self, code: str):
        print(f"Type of code: {type(code)}, Value of code: {code}")
        try:
            mock_base = (os.getenv("DISCORD_MOCK_API_BASE_URL") or "").strip()
            if mock_base:
                guild_id = int(code)
                resp = await asyncio.to_thread(
                    requests.get,
                    f"{mock_base.rstrip('/')}/discord/servers/{guild_id}/members",
                    timeout=10,
                )
                if resp.status_code == 404:
                    raise Exception("Guild not found or not cached.")
                resp.raise_for_status()
                return [
                    {
                        "id": str(member["id"]),
                        "name": member["name"],
                        "roles": [
                            role
                            for role in (member.get("roles") or [])
                            if role != "@everyone"
                        ],
                    }
                    for member in resp.json()
                    if not member.get("bot")
                ]

            if not client.is_ready():
                raise Exception("Discord client is not ready. Please try again later.")

            guild_id = int(code)
            guild = client.get_guild(guild_id)
            logging.info(f"Guild ID: {guild_id}, Guild: {guild}")
            if guild is None:
                raise Exception("Guild not found or not cached.")

            members = []
            async for member in guild.fetch_members(limit=None):
                # is_uniflow = any(role.name == "UniFlow" for role in member.roles)
                # if is_uniflow:
                #     continue

                # Remove other bots from the list
                if member.bot:
                    continue

                members.append(
                    {
                        "id": str(member.id),
                        "name": member.name,
                        "roles": [
                            role.name
                            for role in member.roles
                            if role.name != "@everyone"
                        ],
                    }
                )
            return members
        except Exception as e:
            logging.error(f"Error fetching members: {e}")
            raise HTTPException(status_code=400, detail=str(e))

    async def return_servers(self, user_id: int):
        try:
            servers = await asyncio.to_thread(
                self.backend.get_temp_discord_servers, user_id
            )
            logging.info(f"Retrieved temporary Discord servers: {servers}")
            return servers
        except FileNotFoundError:
            return []

    async def get_telegram_chat(self, payload_token: str):
        return await asyncio.to_thread(self.backend.get_telegram_chat, payload_token)

    def get_telegram_admins(self, chat_id: str):
        bot_token = os.getenv("TELEGRAM_BOT_TOKEN")
        if not bot_token:
            raise HTTPException(
                status_code=503,
                detail="Telegram member lookup is not configured.",
            )

        try:
            response = requests.get(
                f"https://api.telegram.org/bot{bot_token}/getChatAdministrators",
                params={"chat_id": chat_id},
                timeout=10,
            )
            response.raise_for_status()
            payload = response.json()
        except (requests.RequestException, ValueError) as exc:
            logger.warning(
                "Telegram administrator lookup failed for chat_id %s", chat_id
            )
            raise HTTPException(
                status_code=502,
                detail="Unable to retrieve Telegram group administrators.",
            ) from exc

        if not payload.get("ok"):
            logger.warning(
                "Telegram rejected administrator lookup for chat_id %s", chat_id
            )
            raise HTTPException(
                status_code=502,
                detail="Unable to retrieve Telegram group administrators.",
            )

        admins = []
        for admin in payload.get("result", []):
            user = admin.get("user", {})
            if user.get("is_bot"):
                continue
            name = " ".join(
                part for part in (user.get("first_name"), user.get("last_name")) if part
            ) or user.get("username")
            admins.append(
                {
                    "id": str(user["id"]),
                    "name": name or "Telegram user",
                    "roles": [admin["status"]],
                }
            )
        return admins

    async def delete_temp_discord_servers(self, user_id: int):
        return await asyncio.to_thread(
            self.backend.delete_temp_discord_servers, user_id
        )

    async def delete_temp_telegram_groups(self, chat_id: str):
        return await asyncio.to_thread(
            self.backend.delete_temp_telegram_groups, chat_id
        )

    def addbot_callback(self, request: Request):
        server_id = request.query_params.get("guild_id")
        url = f"{ADD_BOT_URL}&server_id={server_id}"
        logging.info("Discord Callback: Checkpoint")
        try:
            return HTMLResponse(f"""
            <!DOCTYPE html>
            <html>
            <head>
                <title>Discord authorization successful!</title>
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

    async def get_discord_messages(
        self, server_id: str, latestTimestamp: Optional[str] = None
    ):
        try:
            if not client.is_ready():
                raise Exception("Discord client is not ready. Please try again later.")

            guild = client.get_guild(int(server_id))
            if guild is None:
                raise Exception("Guild not found or not cached.")

            if not latestTimestamp:
                logging.info(
                    f"No previous extraction time found for server {server_id}. Fetching all messages."
                )

            # Get project id
            project_id = await asyncio.to_thread(
                self.database_services.projects.get_project_id, server_id
            )

            messages_data = []

            # Get private channel for this project
            private_channel_ids = await asyncio.to_thread(
                self.database_services.projects.get_private_channel_ids, project_id
            )

            for channel in guild.text_channels:
                # Skip channels that are in the private channel list
                if private_channel_ids and str(channel.id) in private_channel_ids:
                    logging.info(
                        "Skipping private channel: %s (ID: %s)",
                        channel.name,
                        channel.id,
                    )
                    continue

                logging.info(f"Channel: {channel.name}, ID: {channel.id}")

                refined_channel = client.get_channel(channel.id)
                if refined_channel is None:
                    logging.warning(f"Channel {channel.name} not found or not cached.")
                    continue
                try:
                    async for message in refined_channel.history(
                        limit=None, oldest_first=True
                    ):
                        if latestTimestamp:
                            message_time = message.created_at.isoformat()
                            if message_time <= latestTimestamp:
                                continue

                        os.makedirs("attachments", exist_ok=True)
                        raw_attachments = [
                            attachment.url for attachment in message.attachments
                        ]
                        attachments = []
                        for index, attachment in enumerate(raw_attachments):
                            response = requests.get(attachment)
                            if response.status_code == 200:
                                filename = os.path.basename(attachment).split("?")[0]
                                extension = os.path.splitext(filename)[1]
                                refined_filename = f"attachments/{channel.id}_{message.id}_{index}{extension}"
                                with open(refined_filename, "wb") as f:
                                    f.write(response.content)
                                attachments.append(
                                    self.external_services.backblaze.backblaze_upload(
                                        refined_filename
                                    )
                                )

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

    async def get_discord_ai_messages(
        self, project_id, server_id, cursor_time, cursor_id, limit, *, with_attachments
    ):
        mock_base = (os.getenv("DISCORD_MOCK_API_BASE_URL") or "").strip()
        if mock_base:
            private_ids = await asyncio.to_thread(
                self.database_services.projects.get_private_channel_ids, project_id
            )
            if private_ids is None:
                raise RuntimeError("Discord private channels could not be resolved.")
            private_set = {str(channel_id) for channel_id in private_ids}
            resp = await asyncio.to_thread(
                requests.get,
                f"{mock_base.rstrip('/')}/discord/servers/{server_id}/messages",
                timeout=10,
            )
            resp.raise_for_status()
            raw_items = resp.json()
            candidates = []
            for item in raw_items:
                if str(item.get("channel_id", "")) in private_set:
                    continue
                ts_raw = str(item.get("timestamp", "")).rstrip("Z")
                timestamp = datetime.fromisoformat(ts_raw)
                if timestamp.tzinfo is not None:
                    timestamp = timestamp.astimezone(timezone.utc).replace(tzinfo=None)
                msg_id = int(item["message_id"])
                if cursor_time is not None and (
                    timestamp < cursor_time
                    or (
                        timestamp == cursor_time
                        and (cursor_id is None or msg_id <= cursor_id)
                    )
                ):
                    continue
                candidates.append((timestamp, msg_id, item))
            candidates.sort(key=lambda entry: (entry[0], entry[1]))
            return [
                {
                    "message_id": str(item["message_id"]),
                    "sender_id": str(item["sender_id"]),
                    "timestamp": timestamp.isoformat(),
                    "content": str(item.get("content", "")),
                    "attachments": list(item.get("attachments") or []) if with_attachments else [],
                }
                for timestamp, _msg_id, item in candidates[:limit]
            ]

        if not client.is_ready():
            raise RuntimeError("Discord is unavailable.")
        guild = client.get_guild(int(server_id))
        if guild is None:
            raise RuntimeError("Discord server is unavailable.")
        private_ids = await asyncio.to_thread(
            self.database_services.projects.get_private_channel_ids, project_id
        )
        if private_ids is None:
            raise RuntimeError("Discord private channels could not be resolved.")
        private_ids = {str(channel_id) for channel_id in private_ids}
        bot_member = guild.me
        if bot_member is None:
            raise RuntimeError("Discord bot membership is unavailable.")
        after = (
            cursor_time.replace(tzinfo=timezone.utc) - timedelta(milliseconds=1)
            if cursor_time is not None
            else None
        )
        candidates = []
        for channel in guild.text_channels:
            permissions = channel.permissions_for(bot_member)
            if (
                str(channel.id) in private_ids
                or not permissions.view_channel
                or not permissions.read_message_history
            ):
                continue
            count = 0
            async for message in channel.history(
                limit=None, after=after, oldest_first=True
            ):
                timestamp = message.created_at.astimezone(timezone.utc).replace(
                    tzinfo=None
                )
                if cursor_time is not None and (
                    timestamp < cursor_time
                    or (
                        timestamp == cursor_time
                        and (cursor_id is None or message.id <= cursor_id)
                    )
                ):
                    continue
                candidates.append((timestamp, message.id, message))
                count += 1
                if count == limit:
                    break

        result = []
        for timestamp, message_id, message in sorted(candidates)[:limit]:
            attachments = []
            if with_attachments:
                for attachment in message.attachments:
                    data = await attachment.read()
                    key = await asyncio.to_thread(
                        self.external_services.backblaze.upload_stream_to_backblaze,
                        BytesIO(data),
                        attachment.filename,
                        attachment.content_type,
                    )
                    attachments.append(key)
            result.append(
                {
                    "message_id": str(message_id),
                    "sender_id": str(message.author.id),
                    "timestamp": timestamp.isoformat(),
                    "content": message.content,
                    "attachments": attachments,
                }
            )
        return result

    def get_telegram_ai_messages(
        self, server_id, cursor_time, cursor_id, limit, *, with_attachments
    ):
        messages = self.backend.get_telegram_ai_messages(
            int(server_id), cursor_time, cursor_id, limit
        )
        for message in messages:
            attachments = []
            if with_attachments:
                attachments = self.backend.get_telegram_attachment(message["id"])
                if attachments is None:
                    raise RuntimeError("Telegram attachments are unavailable.")
            message["attachments"] = attachments
        return messages

    def add_bot(self):
        try:
            return {"url": TELEGRAM_BOT_URL}
        except Exception as e:
            logger.error(f"Error generating Telegram bot URL: {e}")
            raise HTTPException(status_code=500, detail="Internal Server Error")

    async def get_telegram_messages(
        self, chat_id: int, latestTimestamp: Optional[str] = None
    ):
        try:
            if not latestTimestamp:
                logger.info(f"No extraction time found for chat_id: {chat_id}")

            messages = await asyncio.to_thread(
                self.backend.get_telegram_message, chat_id
            )

            if messages is None:
                raise HTTPException(status_code=404, detail="Message not found")

            if latestTimestamp:
                messages = [
                    message
                    for message in messages
                    if message["timestamp"] > latestTimestamp
                ]

            async def process_message(message):
                attachments = await asyncio.to_thread(
                    self.backend.get_telegram_attachment,
                    message["id"],
                )

                if attachments:
                    message["attachments"] = await asyncio.gather(
                        *[
                            asyncio.to_thread(
                                self.external_services.backblaze.get_backblaze_url,
                                attachment,
                            )
                            for attachment in attachments
                        ]
                    )
                else:
                    message["attachments"] = None

                return message

            messages = await asyncio.gather(
                *[process_message(message) for message in messages]
            )

            return messages

        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error retrieving messages for chat_id {chat_id}: {e}")
            raise HTTPException(
                status_code=500,
                detail="Internal Server Error",
            )

    async def notify_task_assigned(
        self,
        server_id: str,
        messaging_account_id: str,
        username: str,
        content: str,
        user_id: int,
        project_id: int,
        platform: str,
        private_channel_id: str | None = None,
    ):
        if platform == "Discord":
            await send_discord_message(
                server_id=server_id,
                project_id=project_id,
                messaging_account_id=messaging_account_id,
                username=username,
                message=content,
                user_id=user_id,
                private_channel_id=private_channel_id,
            )
        elif platform == "Telegram":
            # Create a body for the request to the Telegram bot server
            body = {
                "server_id": server_id,
                "username": username,
                "private_channel_id": private_channel_id,
                "message": content,
            }
            response = requests.post(
                f"{TELEGRAM_BOT_SERVER_URL}/stream",
                json=body,
            )
            logger.info(
                "Notification sent to Telegram for user_id: %s, status_code: %s, response: %s",
                user_id,
                response.status_code,
                response.text,
            )
            if response.status_code == 200:
                # Update private_channel_id in the response.json is not None
                response_data = response.json()
                if isinstance(response_data, dict) and response_data.get(
                    "private_channel_id"
                ):
                    await asyncio.to_thread(
                        self.database_services.update_private_channel_id,
                        user_id=user_id,
                        project_id=project_id,
                        private_channel_id=response_data["private_channel_id"],
                    )
            else:
                logger.error(
                    "Failed to send notification to Telegram for user_id: %s, status_code: %s, response: %s",
                    user_id,
                    response.status_code,
                    response.text,
                )
