import json
import logging
from collections.abc import Callable
from typing import Annotated, Type, TypeVar, Optional
from uuid import uuid4

from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel, Field, StringConstraints

from ...schemas.purpose import (
    PurposeProposal,
    PurposeProposalAssignment,
    PurposeProposalItem,
    Purpose,
    GeneratedPurposeProposals,
)
from ...schemas.sprint import (
    SprintProposal,
    SprintProposalAssignment,
    SprintProposalItem,
    GeneratedSprint,
    GeneratedSprintProposal,
    GeneratedSprintProposals,
    Sprint,
)
from ...schemas.task import GeneratedTaskResponse, Message, TaskResponse
from ...utils.config import (
    GEMINI_MODELS,
    TASK_EXTRACTION_INS_FILE_PATH,
    SPRINT_PROPOSAL_INS_FILE_PATH,
    PURPOSE_PROPOSAL_INS_FILE_PATH,
)
from ...schemas.summary import GeneratedSummary

TModel = TypeVar("TModel", bound=BaseModel)
_NonBlankKey = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class _GeminiSprintAssignment(SprintProposalAssignment):
    sprint_key: _NonBlankKey = Field(...)


class _GeminiPurposeAssignment(PurposeProposalAssignment):
    purpose_key: _NonBlankKey = Field(...)


class _GeminiSprintDraft(BaseModel):
    sprints: list[SprintProposalItem]
    assignments: list[_GeminiSprintAssignment]


class _GeminiPurposeDraft(BaseModel):
    purposes: list[PurposeProposalItem]
    assignments: list[_GeminiPurposeAssignment]


load_dotenv()
logger = logging.getLogger(__name__)


class GeminiService:
    """Runs task extraction and structured project-planning requests."""

    def __init__(self, models: list[str] | None = None, *, strict: bool = False):
        self.strict = strict
        self.models = list(GEMINI_MODELS if models is None else models)

    def extract_task_helper(
        self,
        client: genai.Client,
        payload: dict,
    ) -> GeneratedTaskResponse | None:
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
                        "response_json_schema": GeneratedTaskResponse.model_json_schema(),
                    },
                )

                if not response.text:
                    logger.warning("Model %s returned empty response", model)
                    raise ValueError("Empty response from model")

                result = GeneratedTaskResponse.model_validate_json(response.text)
                logger.info(
                    "Task extraction succeeded using model %s with %d tasks extracted",
                    model,
                    len(result.tasks) if result.tasks else 0,
                )
                return result
            except Exception as exc:
                if self.strict:
                    raise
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
    ) -> GeneratedTaskResponse | None:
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
        return self.extract_task_helper(client, payload)

    def summarize(
        self,
        client: genai.Client,
        messages: list[Message],
        previous: Optional[str],
    ) -> GeneratedSummary | None:
        depth_guidance = {
            "concise": "Keep it concise (3-5 bullet points covering only key decisions and blockers).",
            "detailed": "Provide a thorough Markdown summary with Overview, Key Decisions, Task Updates, Open Questions, and Action Items.",
        }.get("Provide a clear, structured Markdown summary.")

        transcript = "\n".join(
            f"- [{m.get('timestamp', '')}] {m.get('content', '').strip()}"
            for m in messages
        )
        previous_block = (
            previous.strip()
            if previous and previous.strip()
            else "None (first summary)."
        )
        prompt = (
            "You are UniFlow's project intelligence assistant.\n"
            f"Style instruction: {depth_guidance}\n"
            "Merge the new messages below into the previous summary, preserving still-relevant context "
            "and highlighting new decisions, progress, and blockers. Return only Markdown.\n\n"
            f"## Previous Summary\n{previous_block}\n\n"
            f"## New Messages ({len(messages)})\n{transcript}\n"
        )

        last_exc: Optional[Exception] = None
        for model in self.models:
            try:
                response = client.models.generate_content(
                    model=model,
                    contents=prompt,
                )
                text = (getattr(response, "text", None) or "").strip()
                if self.strict and not text:
                    raise ValueError("Empty summary.")
                usage = getattr(response, "usage_metadata", None)
                tokens = (
                    int(getattr(usage, "total_token_count", 0) or 0) if usage else 0
                )
                return GeneratedSummary(text=text, model=model, tokens_used=tokens)
            except Exception as exc:
                if self.strict:
                    raise
                last_exc = exc
                logger.warning("Model %s failed for summary: %s", model, exc)

        logger.error("All models failed for summary: %s", last_exc)
        return None

    def sprint_propose(
        self,
        client: genai.Client,
        existing_sprints: list[Sprint],
        unsprinted_tasks: list[TaskResponse],
    ):
        with open(SPRINT_PROPOSAL_INS_FILE_PATH, "r", encoding="utf-8") as f:
            prompt_template = f.read()

        payload = {
            "existing_sprints": [
                sprint.model_dump(mode="json") for sprint in existing_sprints
            ],
            "unsprinted_tasks": [
                task.model_dump(mode="json") for task in unsprinted_tasks
            ],
        }

        prompt = (
            f"{prompt_template}\n\n"
            "# Input\n"
            f"{json.dumps(payload, indent=2, ensure_ascii=False)}\n\n"
        )

        for model in self.models:
            try:
                response = client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config={
                        "response_mime_type": "application/json",
                        "response_json_schema": GeneratedSprintProposals.model_json_schema(),
                    },
                )

                if not response.text:
                    raise ValueError("Empty response from model")

                result = GeneratedSprintProposals.model_validate_json(response.text)

                logger.info(
                    "Sprint proposal succeeded using model %s with %d proposals",
                    model,
                    len(result.proposals),
                )

                return result

            except Exception as exc:
                if self.strict:
                    raise
                logger.warning(
                    "Model %s failed for sprint proposal: %s",
                    model,
                    exc,
                )

        return None

    def purpose_propose(
        self,
        client: genai.Client,
        existing_purposes: list[Purpose],
        unpurposed_tasks: list[TaskResponse],
    ):
        with open(PURPOSE_PROPOSAL_INS_FILE_PATH, "r", encoding="utf-8") as f:
            prompt_template = f.read()

        payload = {
            "existing_purposes": [
                purpose.model_dump(mode="json") for purpose in existing_purposes
            ],
            "unpurposed_tasks": [
                task.model_dump(mode="json") for task in unpurposed_tasks
            ],
        }

        prompt = (
            f"{prompt_template}\n\n"
            "# Input\n"
            f"{json.dumps(payload, indent=2, ensure_ascii=False)}\n\n"
        )

        for model in self.models:
            try:
                response = client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config={
                        "response_mime_type": "application/json",
                        "response_json_schema": GeneratedPurposeProposals.model_json_schema(),
                    },
                )

                if not response.text:
                    raise ValueError("Empty response from model")

                result = GeneratedPurposeProposals.model_validate_json(response.text)

                logger.info(
                    "Purpose proposal succeeded using model %s with %d proposals",
                    model,
                    len(result.proposals),
                )

                return result

            except Exception as exc:
                if self.strict:
                    raise
                logger.warning(
                    "Model %s failed for purpose proposal: %s",
                    model,
                    exc,
                )

        return None

    # def _generate_structured_json(
    #     self,
    #     client: genai.Client,
    #     prompt: str,
    #     schema: Type[TModel],
    #     task_label: str,
    #     validate_draft: Callable[[TModel], None] | None = None,
    # ) -> TModel | None:
    #     """Try each configured Gemini model until structured JSON validates."""
    #     for model in self.models:
    #         try:
    #             response = client.models.generate_content(
    #                 model=model,
    #                 contents=prompt,
    #                 config={
    #                     "response_mime_type": "application/json",
    #                     "response_json_schema": schema.model_json_schema(),
    #                 },
    #             )
    #             if not response.text:
    #                 raise ValueError("Empty response from model")
    #             draft = schema.model_validate_json(response.text)
    #             if validate_draft is not None:
    #                 validate_draft(draft)
    #             return draft
    #         except Exception as exc:
    #             logger.warning("Model %s failed for %s: %s", model, task_label, exc)
    #     logger.error("All models failed for %s.", task_label)
    #     return None

    # @staticmethod
    # def _validate_proposal_assignments(
    #     expected_task_ids: set[int],
    #     existing_target_ids: set[int],
    #     assignments: list[tuple[int, str]],
    #     targets: list[tuple[str, int | None]],
    # ) -> None:
    #     task_ids = {task_id for task_id, _ in assignments}
    #     if len(task_ids) != len(assignments) or task_ids != expected_task_ids:
    #         raise ValueError("The proposal must assign every input task exactly once.")

    #     target_keys: set[str] = set()
    #     for key, target_id in targets:
    #         if not key.strip() or key in target_keys:
    #             raise ValueError("Proposal target keys must be nonblank and unique.")
    #         if target_id is not None and target_id not in existing_target_ids:
    #             raise ValueError(
    #                 "The proposal refers to a target outside the supplied project data."
    #             )
    #         target_keys.add(key)

    #     if any(key not in target_keys for _, key in assignments):
    #         raise ValueError(
    #             "Every assignment must refer to a defined proposal target."
    #         )

    # def propose_sprints_with_ai(
    #     self,
    #     client: genai.Client,
    #     existing_sprints: list[dict],
    #     unsprinted_tasks: list[dict],
    # ) -> SprintProposal | None:
    #     """Use Gemini to assign unsprinted tasks to existing or newly proposed sprints."""
    #     payload = {
    #         "existing_sprints": existing_sprints,
    #         "unsprinted_tasks": unsprinted_tasks,
    #     }
    #     prompt = (
    #         "You are a project planning assistant. Assign each unsprinted task to either an "
    #         "existing sprint (keep its sprint_id and sprint_key='sprint-<id>') or propose new "
    #         "sprints (sprint_id=null, sprint_key='new-1', 'new-2', ...) with valid YYYY-MM-DD "
    #         "start_date and end_date (end_date >= start_date). Return exactly one assignment "
    #         "per task_id in unsprinted_tasks, and no other task IDs. Each assignment must "
    #         "have a nonblank sprint_key that matches a sprint in the response. If no "
    #         "existing sprint fits, propose a new one. Include a concise reason.\n\n"
    #         f"# Input\n{json.dumps(payload, indent=2, ensure_ascii=False)}\n"
    #     )

    #     def validate_draft(draft: _GeminiSprintDraft) -> None:
    #         self._validate_proposal_assignments(
    #             {task["id"] for task in unsprinted_tasks},
    #             {sprint["id"] for sprint in existing_sprints},
    #             [(item.task_id, item.sprint_key) for item in draft.assignments],
    #             [(item.sprint_key, item.sprint_id) for item in draft.sprints],
    #         )

    #     draft = self._generate_structured_json(
    #         client, prompt, _GeminiSprintDraft, "sprint proposal", validate_draft
    #     )
    #     if draft is None:
    #         return None
    #     return SprintProposal(
    #         proposal_id=f"sprint-prop-{uuid4().hex[:12]}",
    #         sprints=draft.sprints,
    #         assignments=draft.assignments,
    #     )

    # def propose_purposes_with_ai(
    #     self,
    #     client: genai.Client,
    #     existing_purposes: list[dict],
    #     unpurposed_tasks: list[dict],
    # ) -> PurposeProposal | None:
    #     """Use Gemini to assign unpurposed tasks to existing or newly proposed purposes."""
    #     payload = {
    #         "existing_purposes": existing_purposes,
    #         "unpurposed_tasks": unpurposed_tasks,
    #     }
    #     prompt = (
    #         "You are a project planning assistant. Categorize each unpurposed task into either "
    #         "an existing purpose (keep its purpose_id and purpose_key='purpose-<id>') or propose "
    #         "new purposes (purpose_id=null, purpose_key='new-1', 'new-2', ...) with a concise "
    #         "description. Return exactly one assignment per task_id in unpurposed_tasks, "
    #         "and no other task IDs. Each assignment must have a nonblank purpose_key that "
    #         "matches a purpose in the response. If no existing purpose fits, propose a new "
    #         "one. Include a concise reason.\n\n"
    #         f"# Input\n{json.dumps(payload, indent=2, ensure_ascii=False)}\n"
    #     )

    #     def validate_draft(draft: _GeminiPurposeDraft) -> None:
    #         self._validate_proposal_assignments(
    #             {task["id"] for task in unpurposed_tasks},
    #             {purpose["id"] for purpose in existing_purposes},
    #             [(item.task_id, item.purpose_key) for item in draft.assignments],
    #             [(item.purpose_key, item.purpose_id) for item in draft.purposes],
    #         )

    #     draft = self._generate_structured_json(
    #         client, prompt, _GeminiPurposeDraft, "purpose proposal", validate_draft
    #     )
    #     if draft is None:
    #         return None
    #     return PurposeProposal(
    #         proposal_id=f"purpose-prop-{uuid4().hex[:12]}",
    #         purposes=draft.purposes,
    #         assignments=draft.assignments,
    #     )
