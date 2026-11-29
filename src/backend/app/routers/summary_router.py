import logging
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Path

from ..schemas.summary import SummaryCheckpointResponse, SummaryRequest, SummaryResponse
from ..services.summary_adapters import GeminiSummaryGenerator, PlatformSummaryMessageSource
from ..services.summary_repository import SummaryError
from ..services.summary_services import SummaryService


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


@router.post("/{project_id}/summarize", response_model=SummaryResponse)
def summarize_project(
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    service: Annotated[SummaryService, Depends(get_summary_service)],
    request: Optional[SummaryRequest] = None,
):
    """Merge new messages into the previous summary, or return the cached summary."""
    return execute(lambda: service.summarize(project_id, request or SummaryRequest()))
