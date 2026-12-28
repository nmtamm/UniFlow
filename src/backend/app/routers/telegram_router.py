import logging

from fastapi import APIRouter, Depends, HTTPException

# Import all necessary services
from ..services.messaging.service import MessagingService

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/telegram", tags=["Telegram"])


@router.post("/add-bot", summary="Add bot to a Telegram group")
def add_bot_router():
    return MessagingService().add_bot()


@router.get("/members", summary="Check if bot is added to a Telegram group")
async def get_member_router(payload: str):
    try:
        group = await MessagingService().get_telegram_chat(payload)
        if group is None:
            logger.info(f"Bot is not added to the group for payload: {payload}")
            return {"message": "Bot is not added to the group."}
        return {
            "success": True,
            "message": "Bot is already added to the group.",
            "group": group,
        }
    except Exception as e:
        logger.error(f"Error checking bot status: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.get("/messages", summary="Get messages from a Telegram group")
async def get_message_router(chat_id: str):
    try:
        chat_id = int(chat_id)
        messages = await MessagingService().get_telegram_messages(chat_id)
        if messages is None:
            raise HTTPException(status_code=404, detail="Message not found")
        return messages
    except Exception as e:
        logger.error(f"Error retrieving message for chat_id {chat_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.delete("/messages", summary="Delete temporary Telegram groups for a user")
async def delete_message_router(chat_id: str):
    try:
        success = await MessagingService().delete_temp_telegram_groups(chat_id)
        if not success:
            raise HTTPException(
                status_code=404,
                detail=f"No temporary Telegram groups found for chat_id {chat_id}.",
            )
        return {
            "success": True,
            "message": "Temporary Telegram groups deleted successfully.",
        }
    except Exception as e:
        logger.error(f"Error deleting temporary Telegram groups: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to delete temporary Telegram groups."
        )
