import logging
from typing import Annotated, Optional, Union

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Query, Response, status

from ..schemas.summary import (
    SummaryAsyncTriggerResponse,
    SummaryCheckpointResponse,
    SummaryRequest,
    SummaryResponse,
    SummarySettingsSchema,
    SummaryStatusResponse,
)
from ..services.summaries.repository import SummaryError
from ..services.summaries.service import SummaryService
from ..services.summaries.summary_adapters import (
    GeminiSummaryGenerator,
    PlatformSummaryMessageSource,
)


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/projects", tags=["AI Summary"])


def get_summary_service():
    return SummaryService(
        source=PlatformSummaryMessageSource(),
        llm=GeminiSummaryGenerator(),
    )


def execute(operation):
    try:
        return operation()
    except SummaryError as exc:
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
        raise HTTPException(exc.status_code, exc.detail, headers=headers) from exc
    except Exception as exc:
        logger.exception("Summary operation failed")
        raise HTTPException(500, "Unable to process the project summary.") from exc


@router.get("/{project_id}/summary", response_model=SummaryResponse)
def get_summary(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Read the persisted summary without fetching messages or calling an LLM."""
    return execute(lambda: service.get(project_id))


@router.get("/{project_id}/summary/checkpoints", response_model=list[SummaryCheckpointResponse])
def get_summary_checkpoints(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Retrieve all historical summary checkpoints in chronological order."""
    return execute(lambda: service.get_checkpoints(project_id))


@router.get("/{project_id}/summary/status", response_model=SummaryStatusResponse)
def get_summary_status(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Check status of asynchronous background summarization."""
    return execute(lambda: service.get_status(project_id))


@router.get("/{project_id}/summary/settings", response_model=SummarySettingsSchema)
def get_summary_settings(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Get project AI summary configuration."""
    return execute(lambda: service.get_settings(project_id))


@router.put("/{project_id}/summary/settings", response_model=SummarySettingsSchema)
def update_summary_settings(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    settings: SummarySettingsSchema,
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Update project AI summary configuration."""
    return execute(lambda: service.update_settings(project_id, settings.model_dump()))


@router.post(
    "/{project_id}/summarize",
    response_model=Union[SummaryResponse, SummaryAsyncTriggerResponse],
)
def summarize_project(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
    background_tasks: BackgroundTasks,
    response: Response,
    request: Optional[SummaryRequest] = None,
    async_mode: bool = Query(False, description="Run in background and return 202 immediately"),
):
    """Merge new messages into the previous summary asynchronously (202) or synchronously (200)."""
    if async_mode:
        response.status_code = status.HTTP_202_ACCEPTED
        background_tasks.add_task(
            service.run_background_summarize,
            project_id,
            request or SummaryRequest(),
        )
        return SummaryAsyncTriggerResponse(
            status="processing",
            message="Summarization task scheduled in background.",
            project_id=project_id,
        )

    return execute(lambda: service.summarize(project_id, request or SummaryRequest()))
