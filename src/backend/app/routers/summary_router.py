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
from google import genai

# Import all necessary schemas
from ..schemas.summary import (
    SummaryCheckpointResponse,
    SummaryStatusResponse,
)
from ..schemas.project import AutoServiceStatus, Project

# Import all necessary services
from ..services.summaries.service import SummaryService
from ..services.projects.service import ProjectService

# Import all necessary error classes
from ..error.summary import SummaryError

# Import all necessary utilities
from ..utils.config import GEMINI_API_KEYS

from .project_ai_run_routes import (
    get_project_runs,
    manual_ai_request,
    get_project_ai_caller,
    run_project_ai,
)
from ..services.ai.feature import project_byo_enabled

logger = logging.getLogger(__name__)
router = APIRouter(tags=["AI Summary"])


@router.get(
    "/{user_id}/projects/{project_id}/summary/checkpoints",
    response_model=list[SummaryCheckpointResponse],
    summary="Retrieve all historical summary checkpoints in chronological order",
)
async def get_summary_checkpoints(
    user_id: int,
    project_id: int,
):
    """Retrieve all historical summary checkpoints in chronological order."""
    try:
        return await SummaryService().get_checkpoints(project_id)
    except SummaryError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/{user_id}/projects/{project_id}/summarize",
    response_model=SummaryStatusResponse,
    summary="Trigger summarization for a specific project",
)
async def summarize_project(
    user_id: int,
    project_id: Annotated[int, Path(gt=0, le=2147483647)],
    response: Response,
    caller_id: Annotated[int | None, Depends(get_project_ai_caller)],
    runs=Depends(get_project_runs),
):
    with manual_ai_request(user_id, project_id, "summary"):
        if not project_byo_enabled():
            return await legacy_summarize_project(user_id, project_id)
        return await run_project_ai(
            runs, response, project_id, "summary", user_id, caller_id
        )


async def legacy_summarize_project(
    user_id: int,
    project_id: int,
):
    # Get current summarization status
    project = await ProjectService().get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project with ID {project_id} not found.",
        )

    # Check if LLM is enabled or not
    llm_enabled = await ProjectService().llm_call_enabled(project_id)
    if not llm_enabled:
        logger.info(
            "Summarization skipped for project %s due to LLM call restrictions.",
            project_id,
        )
        return SummaryStatusResponse(
            project_id=project_id,
            status=project.summarization_status,
            message="Summarization skipped due to LLM call restrictions.",
        )

    summarization_status = (
        project.summarization_status
        if project.summarization_status
        else AutoServiceStatus.IDLE
    )

    if summarization_status == AutoServiceStatus.PROCESSING:
        return SummaryStatusResponse(
            project_id=project_id,
            status=summarization_status,
            message="Summarization is already in progress.",
        )
    else:
        for index, api_key in enumerate(GEMINI_API_KEYS):
            try:
                result = await SummaryService().summarize(
                    genai.Client(
                        api_key=api_key,
                        http_options={
                            "timeout": 25000,
                            "retry_options": {"attempts": 1},
                        },
                    ),
                    project_id,
                )
                if (
                    result is not None
                ):  # Prevent continuing summarization if the result is empty or None
                    project = await ProjectService().get_project(project_id)
                    if project is None:
                        raise HTTPException(
                            status_code=status.HTTP_404_NOT_FOUND,
                            detail=f"Project with ID {project_id} not found.",
                        )

                    return SummaryStatusResponse(
                        project_id=project_id,
                        status=project.summarization_status,
                        message="Summarization completed successfully.",
                    )
            except SummaryError as exc:
                if exc.status_code == 503:
                    if index < len(GEMINI_API_KEYS) - 1:
                        logger.warning(
                            "Gemini API key %d failed with 503, trying next key.",
                            index + 1,
                        )
                        continue
                    break
                raise HTTPException(
                    status_code=exc.status_code,
                    detail=exc.detail,
                ) from exc
        return SummaryStatusResponse(
            project_id=project_id,
            status=AutoServiceStatus.FAILED,
            message="All Gemini API keys failed. Please try again later.",
        )


@router.get(
    "/summaries",
    response_model=list[SummaryCheckpointResponse],
    summary="Retrieve summary checkpoints sending from a Telegram group",
)
async def get_telegram_summary_checkpoint(messaging_account_id: str, server_id: str):

    # Step 1: Get project_id from group_id
    project_id = await ProjectService().get_project_id(str(server_id))

    project = await ProjectService().get_project(project_id)

    # Step 2: Get all summary checkpoints for the project_id
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project with group ID {server_id} not found.",
        )

    # Step 3: Get all project members
    project_members = await ProjectService().get_project_members(project.id)

    messaging_account_ids = [
        member["messaging_account_id"] for member in project_members
    ]

    if str(messaging_account_id) not in messaging_account_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"User with ID {messaging_account_id} is not a member of the project.",
        )

    try:
        checkpoints = await SummaryService().get_checkpoints(project.id)
    except SummaryError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return checkpoints
