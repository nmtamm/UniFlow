from fastapi import APIRouter, Request, Depends, HTTPException
from ..services.message_services import create_topic
from telegram import Bot
import os
from dotenv import load_dotenv
from pydantic import BaseModel
from telegram.error import BadRequest
import logging

load_dotenv()
BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")
router = APIRouter()

logger = logging.getLogger(__name__)


class StreamRequest(BaseModel):
    server_id: str
    username: str
    private_channel_id: str | None = None
    message: str


@router.post("/stream")
async def stream_notifications(payload: StreamRequest, request: Request):
    bot: Bot = request.app.state.bot

    chat_id = int(payload.server_id)
    topic_id = None
    thread_id = int(payload.private_channel_id) if payload.private_channel_id else None

    if thread_id is None:
        chat = await bot.get_chat(chat_id)
        if not getattr(chat, "is_forum", False):
            raise HTTPException(
                status_code=400,
                detail="Topics are not enabled in this Telegram group. Enable Topics in Group Settings -> Edit -> Topics.",
            )
        try:
            topic = await bot.create_forum_topic(chat_id=chat_id, name=payload.username)
            topic_id = topic.message_thread_id
            thread_id = topic_id
        except BadRequest as exc:
            raise HTTPException(
                status_code=400, detail=f"Telegram error: {exc.message}"
            )

    await bot.send_message(
        chat_id=chat_id,
        message_thread_id=thread_id,
        text=payload.message,
    )

    if topic_id is not None:
        return {"private_channel_id": str(topic_id)}

    return {"private_channel_id": None}
