from ..services.telegram_services import (
    add_bot,
    get_message
)

from ..services.database_services import (
    get_telegram_chat,
)

from fastapi import APIRouter, Request, HTTPException
import logging

logger = logging.getLogger(__name__)
router = APIRouter()

@router.post("/telegram/addbot")
def add_bot_router():
    return add_bot()

@router.get("/telegram/members")
def get_member_router(payload: str):
    try:
        group = get_telegram_chat(payload)
        if group is None:
            logger.info(f"No group found for payload: {payload}")
            return {"message": "Bot is not added to the group."}
        return {"success":True,
                "message": "Bot is already added to the group.",
                "group": group}
    except Exception as e:
        logger.error(f"Error checking bot status: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")

@router.get("/telegram/messages")
def get_message_router(chat_id: str):
    try:
        chat_id = int(chat_id)
        messages = get_message(chat_id)
        if messages is None:
            logger.info(f"No message found for chat_id: {chat_id}")
            raise HTTPException(status_code=404, detail="Message not found")
        return messages
    except Exception as e:
        logger.error(f"Error retrieving message for chat_id {chat_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")