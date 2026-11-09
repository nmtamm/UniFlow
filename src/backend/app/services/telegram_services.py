import logging
from fastapi import Request, HTTPException
from fastapi.responses import HTMLResponse
import requests
import os
from dotenv import load_dotenv
from config import (
    TELEGRAM_BOT_URL,
)

load_dotenv()
logger = logging.getLogger(__name__)

def add_bot():
    try:
        url = TELEGRAM_BOT_URL
        return {"url": url}
    except Exception as e:
        logger.error(f"Error generating Telegram bot URL: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")
