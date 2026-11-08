from ..services.discord_services import (
    discord_login,
    add_bot_to_server,
    return_servers,
    discord_callback,
    addbot_callback,
    get_members,
)
from fastapi import APIRouter, Request, HTTPException
import logging

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/discord/login")
def login():
    return discord_login()


@router.get("/discord/callback/login")
def callback(request: Request):
    return discord_callback(request)


@router.post("/discord/servers/{server_id}")
def add_bot(server_id: str):
    return add_bot_to_server(server_id)


@router.get("/discord/servers")
def get_servers():
    servers = return_servers()
    return {"servers": servers}


@router.get("/discord/servers/{server_id}/members")
async def get_server_members(server_id: str):
    logging.info(f"Getting members for server: {server_id}")
    members = await get_members(server_id)
    return {"members": members}


@router.get("/discord/callback/addbot")
def discord_addbot_callback(request: Request):
    return addbot_callback(request)
