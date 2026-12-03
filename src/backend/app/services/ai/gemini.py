import json
import logging
from typing import Type, TypeVar
from uuid import uuid4

from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel

from ...schemas.purpose import PurposeProposal, PurposeProposalDraft
from ...schemas.sprint import SprintProposal, SprintProposalDraft
from ...schemas.task import GeminiResponse, Message
from ...utils.config import GEMINI_MODELS, TASK_EXTRACTION_INS_FILE_PATH

TModel = TypeVar("TModel", bound=BaseModel)

load_dotenv()
logger = logging.getLogger(__name__)


class GeminiService:
    """Runs task extraction and structured project-planning requests."""

    def __init__(self, models: list[str] | None = None):
        self.models = list(GEMINI_MODELS if models is None else models)

    def extract_task_helper(
        self,
        client: genai.Client,
        payload: dict,
    ) -> GeminiResponse | None:
        with open(TASK_EXTRACTION_INS_FILE_PATH, "r", encoding="utf-8") as f:
            prompt_template = f.read()

        prompt = (
            f"{prompt_template}\n\n"
            "# Input\n"
            f"{json.dumps(payload, indent=2, ensure_ascii=False)}\n\n"
        )

        errors = []
        for model in self.models:
            try:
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
                    "Task extraction succeeded using model %s with %d tasks extracted",
                    model,
                    len(result.tasks) if result.tasks else 0,
                )
                return result
            except Exception as exc:
                logger.warning("Model %s failed: %s", model, str(exc))
                errors.append(f"{model}: {str(exc)}")

        logger.error("All models failed to extract tasks.")
        return None

    def extract_task(
        self,
        client: genai.Client,
        purpose: list[str],
        sprint: list[str],
        messages: list[Message],
    ) -> GeminiResponse | None:
        payload = {
            "sprint": sprint,
            "purpose": purpose,
            "messages": [
                message.model_dump(mode="json")
                if isinstance(message, Message)
                else message
                for message in messages
            ],
        }
        return self.extract_task_helper(client, payload)

    def _generate_structured_json(
        self,
        client: genai.Client,
        prompt: str,
        schema: Type[TModel],
        task_label: str,
    ) -> TModel | None:
        """Try each configured Gemini model until structured JSON validates."""
        for model in self.models:
            try:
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
        self,
        client: genai.Client,
        existing_sprints: list[dict],
        unsprinted_tasks: list[dict],
    ) -> SprintProposal | None:
        """Assign unsprinted tasks to existing or newly proposed sprints."""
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
        draft = self._generate_structured_json(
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
        self,
        client: genai.Client,
        existing_purposes: list[dict],
        unpurposed_tasks: list[dict],
    ) -> PurposeProposal | None:
        """Assign unpurposed tasks to existing or newly proposed purposes."""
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
        draft = self._generate_structured_json(
            client, prompt, PurposeProposalDraft, "purpose proposal"
        )
        if draft is None:
            return None
        return PurposeProposal(
            proposal_id=f"purpose-prop-{uuid4().hex[:12]}",
            purposes=draft.purposes,
            assignments=draft.assignments,
        )
