from ..services.task_services import auto_extract_task
from ..services.database_services import get_server_id
from fastapi import APIRouter, Request, HTTPException
from google import genai
from dotenv import load_dotenv

import logging
import os

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/task", tags=["Task"])


@router.get("/auto-extract/{server_id}")
async def auto_extract_task_router(server_id: int):
    server_id = get_server_id(server_id)
    if server_id is None:
        raise HTTPException(status_code=404, detail="Server not found.")
    result = await auto_extract_task(genai.Client(api_key=GEMINI_API_KEY), server_id)
    if result is None:
        raise HTTPException(status_code=500, detail="Failed to extract tasks.")
    return {"tasks": result}
