from google import genai
from ..schemas.task import GeminiResponse, ExtractedTask, Message
from ..utils.config import TASK_EXTRACTION_INS_FILE_PATH, GEMINI_MODELS
import json
import logging
from dotenv import load_dotenv
import os

load_dotenv()
logger = logging.getLogger(__name__)

models = GEMINI_MODELS

current_model_index = 0


def extract_task_helper(
    client: genai.Client,
    payload: dict,
):
    # Read prompt template
    logger.info("Reading prompt template from %s", TASK_EXTRACTION_INS_FILE_PATH)
    with open(TASK_EXTRACTION_INS_FILE_PATH, "r", encoding="utf-8") as f:
        prompt_template = f.read()

    prompt = (
        f"{prompt_template}\n\n"
        "# Input\n"
        f"{json.dumps(payload, indent=2, ensure_ascii=False)}\n\n"
    )

    # Try each model until one succeeds
    errors = []

    for index, model in enumerate(models):
        try:
            logger.info(
                "Attempting task extraction using model %s (%d/%d)",
                model,
                index + 1,
                len(models),
            )

            response = client.models.generate_content(
                model=model,
                contents=prompt,
                config={
                    "response_mime_type": "application/json",
                    "response_json_schema": GeminiResponse.model_json_schema(),
                },
            )

            if not response.text:
                logger.warning("Model %s returned empty response", model)
                raise ValueError("Empty response from model")

            result = GeminiResponse.model_validate_json(response.text)

            logger.info(
                "Task extraction succeeded using model %s",
                model,
                "with %d tasks extracted",
                len(result.tasks) if result.tasks else 0,
            )

            return result

        except Exception as e:
            logger.warning(
                "Model %s failed: %s",
                model,
                str(e),
            )
            errors.append(f"{model}: {str(e)}")

            continue

    # All models failed
    logger.error("All models failed to extract tasks.")

    return None


def extract_task(
    client: genai.Client,
    purpose: list[str],
    sprint: list[str],
    messages: list[Message],
):
    payload = {
        "sprint": sprint,
        "purpose": purpose,
        "messages": [
            (
                message.model_dump(mode="json")
                if isinstance(message, Message)
                else message
            )
            for message in messages
        ],
    }
    tasks = extract_task_helper(client, payload)
    return tasks

    # result = []

    # batch_size = 200

    # # Extract 200 messages per time until all messages are processed
    # for batch_index, i in enumerate(
    #     range(0, len(messages), batch_size),
    #     start=1,
    # ):
    #     batch_messages = messages[i : i + batch_size]

        

        

    #     if tasks is None:
    #         logger.info("No task extracted from batch %d to %d", i, i + 200)
    #         continue

    #     result.extend(tasks.tasks if tasks.tasks else [])

    # if not result:
    #     logger.error("No tasks extracted from any batch")
    #     return None
    # logger.info("Extracted %d tasks from all batches", len(result))
    # return GeminiResponse(tasks=result, no_task_reason=None)
