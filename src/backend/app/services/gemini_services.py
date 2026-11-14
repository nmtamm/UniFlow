from google import genai
from ..schemas.task import GeminiResponse, Task, Message
from ..utils.config import TASK_EXTRACTION_INS_FILE_PATH
import json
import logging
from dotenv import load_dotenv
import os

load_dotenv()
logger = logging.getLogger(__name__)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

genai_client = genai.Client(api_key=GEMINI_API_KEY)


def extract_task(
    client: genai.Client,
    purpose: list[str],
    sprint: list[str],
    messages: list[Message],
):
    try:
        # Read markdown file to get the prompt template
        logger.info(f"Reading prompt template from {TASK_EXTRACTION_INS_FILE_PATH}")
        with open(TASK_EXTRACTION_INS_FILE_PATH, "r", encoding="utf-8") as f:
            prompt_template = f.read()

        logger.info("Messages total: %d", len(messages))
        payload = {
            "sprint": sprint,
            "purpose": purpose,
            "messages": [
                (
                    message.model_dump(mode="json")
                    if isinstance(message, Message)
                    else message
                )
                for message in messages[-400:]
            ],
        }

        prompt = (
            f"{prompt_template}\n\n"
            "# Input\n"
            f"{json.dumps(payload, indent=2, ensure_ascii=False)}\n\n"
        )

        temp_response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "response_json_schema": GeminiResponse.model_json_schema(),
            },
        )

        try:
            result = GeminiResponse.model_validate_json(temp_response.text)
            result_dict = json.loads(temp_response.text)
            logger.info(f"Gemini response: {result_dict}")
        except Exception as e:
            logger.error(f"Error parsing Gemini response: {e}")
            raise ValueError("Failed to parse Gemini response")
        return result_dict
    except Exception as e:
        logger.error(f"Error during task extraction: {e}")
        raise ValueError("Task extraction failed")
