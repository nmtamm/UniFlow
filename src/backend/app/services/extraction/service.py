"""REST integration boundary; ingestion, inference, and fact validation live elsewhere."""

from typing import Optional, Protocol, Union

from pydantic import ValidationError

from ...schemas.extraction import ExtractionRequest, ExtractionResponse


class ExtractionError(Exception):
    """An integration failure with a client-safe HTTP message."""

    def __init__(self, status_code: int, detail: str, retry_after: Optional[int] = None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after


class ExtractionBackend(Protocol):
    def extract(self, channel_id: str) -> Union[ExtractionResponse, dict]:
        """Return reviewed-for-validity candidates for the channel's project.

        The integration resolves the project, verifies trusted manager access,
        loads the last_fetched_at window/roster/purposes, and runs the extraction
        pipeline with its fact validator. It must neither save candidates as
        tasks nor advance last_fetched_at before manager review is submitted.
        Raise ExtractionError for known failures.
        """
        ...


class ExtractionService:
    def __init__(self, backend: Optional[ExtractionBackend] = None):
        self.backend = backend

    def extract(self, request: ExtractionRequest) -> ExtractionResponse:
        if self.backend is None:
            raise ExtractionError(503, "Task extraction service is not connected.")
        result = self.backend.extract(request.channel_id)
        try:
            return ExtractionResponse.model_validate(result)
        except ValidationError as exc:
            # Invalid model/integration output is an upstream failure, not an
            # HTTP 422 blaming the caller, and must not expose the raw output.
            raise ExtractionError(502, "Task extraction service returned an invalid result.") from exc


async def auto_extract_task(client, project_id: int):
    """Run the legacy auto-extraction workflow through the shared extraction pipeline."""
    import asyncio

    from ..database_services import (
        get_project_purpose_descriptions,
        get_project_sprint_names,
        get_server_id,
        get_server_platform,
        save_extracted_task,
        update_latest_extraction_time,
    )
    from ..ai.gemini import extract_task as gemini_extract_task
    from ..messaging.service import (
        get_discord_messages,
        get_telegram_messages,
    )

    platform = get_server_platform(project_id)
    if platform is None:
        raise ValueError(f"Server with ID {project_id} not found.")

    server_id = get_server_id(project_id)
    if platform == "Discord":
        messages = await get_discord_messages(server_id)
    elif platform == "Telegram":
        messages = get_telegram_messages(server_id)
    else:
        raise ValueError(f"Unsupported messaging platform: {platform}")

    sprints = get_project_sprint_names(project_id)
    purposes = get_project_purpose_descriptions(project_id)
    batch_size = 200
    total_tasks = []
    for start in range(0, len(messages), batch_size):
        batch_messages = messages[start : start + batch_size]
        tasks = await asyncio.to_thread(
            gemini_extract_task, client, purposes, sprints, batch_messages
        )
        if tasks is None or tasks.no_task_reason is not None:
            continue
        refined_tasks = tasks.tasks or []
        if not refined_tasks:
            continue
        for task in refined_tasks:
            save_extracted_task(task, project_id)
        total_tasks.extend(refined_tasks)

    update_latest_extraction_time(server_id)
    return total_tasks
