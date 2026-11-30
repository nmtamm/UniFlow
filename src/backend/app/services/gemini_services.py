from typing import Type, TypeVar
from uuid import uuid4

from google import genai
from pydantic import BaseModel

from ..schemas.purpose import PurposeProposal, PurposeProposalDraft
from ..schemas.sprint import SprintProposal, SprintProposalDraft
from ..schemas.task import GeminiResponse, ExtractedTask, Message
from ..utils.config import TASK_EXTRACTION_INS_FILE_PATH, GEMINI_MODELS
import json
import logging
from dotenv import load_dotenv
import os

TModel = TypeVar("TModel", bound=BaseModel)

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


def _generate_structured_json(
    client: genai.Client,
    prompt: str,
    schema: Type[TModel],
    task_label: str,
) -> TModel | None:
    """Try each configured Gemini model in order until structured JSON validates."""
    for index, model in enumerate(models):
        try:
            logger.info(
                "Attempting %s using model %s (%d/%d)",
                task_label,
                model,
                index + 1,
                len(models),
            )
            response = client.models.generate_content(
                model=model,
                contents=prompt,
                config={
                    "response_mime_type": "application/json",
                    "response_json_schema": schema.model_json_schema(),
                },
            )
            if not response.text:
                raise ValueError("Empty response from model")
            return schema.model_validate_json(response.text)
        except Exception as exc:
            logger.warning("Model %s failed for %s: %s", model, task_label, exc)
    logger.error("All models failed for %s.", task_label)
    return None


def propose_sprints_with_ai(
    client: genai.Client,
    existing_sprints: list[dict],
    unsprinted_tasks: list[dict],
) -> SprintProposal | None:
    """Use Gemini to assign unsprinted tasks to existing or newly proposed sprints."""
    payload = {
        "existing_sprints": existing_sprints,
        "unsprinted_tasks": unsprinted_tasks,
    }
    prompt = (
        "You are a project planning assistant. Assign each unsprinted task to either an "
        "existing sprint (keep its sprint_id and sprint_key='sprint-<id>') or propose new "
        "sprints (sprint_id=null, sprint_key='new-1', 'new-2', ...) with valid YYYY-MM-DD "
        "start_date and end_date (end_date >= start_date). Include every task_id from "
        "unsprinted_tasks in assignments, with a concise reason.\n\n"
        f"# Input\n{json.dumps(payload, indent=2, ensure_ascii=False)}\n"
    )
    draft = _generate_structured_json(
        client, prompt, SprintProposalDraft, "sprint proposal"
    )
    if draft is None:
        return None
    return SprintProposal(
        proposal_id=f"sprint-prop-{uuid4().hex[:12]}",
        sprints=draft.sprints,
        assignments=draft.assignments,
    )


def propose_purposes_with_ai(
    client: genai.Client,
    existing_purposes: list[dict],
    unpurposed_tasks: list[dict],
) -> PurposeProposal | None:
    """Use Gemini to assign unpurposed tasks to existing or newly proposed purposes."""
    payload = {
        "existing_purposes": existing_purposes,
        "unpurposed_tasks": unpurposed_tasks,
    }
    prompt = (
        "You are a project planning assistant. Categorize each unpurposed task into either "
        "an existing purpose (keep its purpose_id and purpose_key='purpose-<id>') or propose "
        "new purposes (purpose_id=null, purpose_key='new-1', 'new-2', ...) with a concise "
        "description. Include every task_id from unpurposed_tasks in assignments, with a concise reason.\n\n"
        f"# Input\n{json.dumps(payload, indent=2, ensure_ascii=False)}\n"
    )
    draft = _generate_structured_json(
        client, prompt, PurposeProposalDraft, "purpose proposal"
    )
    if draft is None:
        return None
    return PurposeProposal(
        proposal_id=f"purpose-prop-{uuid4().hex[:12]}",
        purposes=draft.purposes,
        assignments=draft.assignments,
    )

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
