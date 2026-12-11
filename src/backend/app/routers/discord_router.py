from ..services.messaging.service import (
    MessagingService,
)
from fastapi import APIRouter, Depends, Request, HTTPException
import logging
from ..schemas.discord import LoginRequest

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/discord", tags=["Discord"])


@router.post("/login", summary="Login with Discord")
def login(
    request: LoginRequest
):
    return MessagingService().discord_login(request.user_id)


@router.get("/callback/login", summary="Discord login callback")
async def callback(
    request: Request
):
    return await MessagingService().discord_callback(request)


@router.post("/servers/{server_id}", summary="Add bot to a Discord server")
def add_bot(server_id: str):
    return MessagingService().add_bot_to_server(server_id)


@router.get("/servers", summary="Get Discord servers for a user")
async def get_servers(
    user_id: int
):
    servers = await MessagingService().return_servers(user_id=user_id)
    return {"servers": servers}


@router.get("/servers/{server_id}/members", summary="Get members of a Discord server")
async def get_server_members(
    server_id: str
):
    logging.info(f"Getting members for server: {server_id}")
    members = await MessagingService().get_members(server_id)
    return {"members": members}


@router.get("/callback/addbot", summary="Discord add bot callback")
def discord_addbot_callback(
    request: Request
):
    return MessagingService().addbot_callback(request)


@router.delete("/servers", summary="Delete temporary Discord servers for a user")
async def delete_temp_servers(
    user_id: int
):
    try:
        success = await MessagingService().delete_temp_discord_servers(user_id)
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
