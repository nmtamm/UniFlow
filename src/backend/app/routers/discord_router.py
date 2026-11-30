from ..services.messaging.service import (
    discord_login,
    add_bot_to_server,
    return_servers,
    discord_callback,
    addbot_callback,
    get_members,
    get_discord_messages as get_messages,
)
from fastapi import APIRouter, Request, HTTPException
import logging
from ..schemas.discord import LoginRequest
from ..services.database_services import delete_temp_discord_servers

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/discord", tags=["Discord"])


@router.post("/login", summary="Login with Discord")
def login(request: LoginRequest):
    logger.info(f"Received login request for user_id: {request.user_id}")
    return discord_login(request.user_id)


@router.get("/callback/login", summary="Discord login callback")
def callback(request: Request):
    return discord_callback(request)


@router.post("/servers/{server_id}", summary="Add bot to a Discord server")
def add_bot(server_id: str):
    return add_bot_to_server(server_id)


@router.get("/servers", summary="Get Discord servers for a user")
def get_servers(user_id: int):
    servers = return_servers(user_id=user_id)
    return {"servers": servers}


@router.get("/servers/{server_id}/members", summary="Get members of a Discord server")
async def get_server_members(server_id: str):
    logging.info(f"Getting members for server: {server_id}")
    members = await get_members(server_id)
    return {"members": members}


@router.get("/callback/addbot", summary="Discord add bot callback")
def discord_addbot_callback(request: Request):
    return addbot_callback(request)


@router.delete("/servers", summary="Delete temporary Discord servers for a user")
def delete_temp_servers(user_id: int):
    try:
        # Call the service function to delete temporary servers for the user
        success = delete_temp_discord_servers(user_id)
        if not success:
            raise HTTPException(
                status_code=404,
                detail=f"No temporary Discord servers found for user_id {user_id}.",
            )
        return {
            "success": True,
            "message": "Temporary Discord servers deleted successfully.",
        }
    except Exception as e:
        logging.error(f"Error deleting temporary Discord servers: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to delete temporary Discord servers."
        )


@router.get("/messages/{server_id}", summary="Get messages from a Discord server")
async def get_server_messages(server_id: str):
    try:
        messages = await get_messages(server_id)
        return {"messages": messages}
    except Exception as e:
        logging.error(f"Error fetching messages for server {server_id}: {e}")
        raise HTTPException(status_code=400, detail=str(e))
