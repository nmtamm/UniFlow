import logging
from typing import Annotated, Optional, Union

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Path,
    Query,
    Response,
    status,
)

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
from ..utils.config import GEMINI_API_KEYS
from google import genai

logger = logging.getLogger(__name__)
router = APIRouter(tags=["AI Summary"])


def get_summary_service():
    return SummaryService()


def execute(operation):
    try:
        return operation()
    except SummaryError as exc:
        headers = (
            {"Retry-After": str(exc.retry_after)}
            if exc.retry_after is not None
            else None
        )
        raise HTTPException(exc.status_code, exc.detail, headers=headers) from exc
    except Exception as exc:
        logger.exception("Summary operation failed")
        raise HTTPException(500, "Unable to process the project summary.") from exc


@router.get("/{user_id}/projects/{project_id}/summary", response_model=SummaryResponse)
def get_summary(
    user_id: int,
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Read the persisted summary without fetching messages or calling an LLM."""
    summary = service.get(project_id)
    return SummaryResponse(
        project_id=project_id,
        summary=summary[-1].summary if summary else None,
        reason="generated" if summary[-1].summary and summary else "up_to_date",
        model=None,
    )


@router.get(
    "/{user_id}/projects/{project_id}/summary/checkpoints",
    response_model=list[SummaryCheckpointResponse],
)
def get_summary_checkpoints(
    user_id: int,
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Retrieve all historical summary checkpoints in chronological order."""
    return execute(lambda: service.get_checkpoints(project_id))


@router.get(
    "/{user_id}/projects/{project_id}/summary/status",
    response_model=SummaryStatusResponse,
)
def get_summary_status(
    user_id: int,
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
):
    """Check status of asynchronous background summarization."""
    return execute(lambda: service.get_status(project_id))


@router.post(
    "/{user_id}/projects/{project_id}/summarize",
    response_model=Union[SummaryResponse, SummaryAsyncTriggerResponse],
)
def summarize_project(
    user_id: int,
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
    background_tasks: BackgroundTasks,
    response: Response,
    async_mode: bool = Query(
        False, description="Run in background and return 202 immediately"
    ),
):
    """Merge new messages into the previous summary asynchronously (202) or synchronously (200)."""
    for index, api_key in enumerate(GEMINI_API_KEYS):
        try:
            if async_mode:
                response.status_code = status.HTTP_202_ACCEPTED
                background_tasks.add_task(
                    service.run_background_summarize,
                    genai.Client(api_key=api_key),
                    project_id,
                )
                return SummaryAsyncTriggerResponse(
                    status="processing",
                    message="Summarization task scheduled in background.",
                    project_id=project_id,
                )

            return execute(
                lambda: service.summarize(genai.Client(api_key=api_key), project_id)
            )
        except SummaryError as exc:
            if exc.status_code == 503 and index < len(GEMINI_API_KEYS) - 1:
                logger.warning(
                    "Gemini API key %d failed with 503, trying next key.", index + 1
                )
                continue
            raise HTTPException(exc.status_code, exc.detail) from exc
    return HTTPException(503, "All Gemini API keys failed. Please try again later.")
