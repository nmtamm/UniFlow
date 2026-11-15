from ..services.task_services import auto_extract_task
from ..services.database_services import get_server_id, get_extracted_tasks
from fastapi import APIRouter, Request, HTTPException
from google import genai
from dotenv import load_dotenv

import logging
import os

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/task", tags=["Task"])


@router.post("/auto-extract/{server_id}")
async def request_auto_extract_task_router(server_id: int):
    server_id = get_server_id(server_id)
    if server_id is None:
        raise HTTPException(status_code=404, detail="Server not found.")
    result = await auto_extract_task(genai.Client(api_key=GEMINI_API_KEY), server_id)
    if result is None:
        return {
            "success": False,
            "message": "No tasks could be extracted from the messages.",
        }
    return {
        "success": True,
        "message": "Tasks extracted successfully.",
    }


@router.get("/auto-extract/{server_id}")
def get_auto_extract_task_router(server_id: int):
    try:
        result = get_extracted_tasks(server_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Server not found.")
        return result
    except Exception as e:
        logger.error(f"Error in get_auto_extract_task_router: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")
