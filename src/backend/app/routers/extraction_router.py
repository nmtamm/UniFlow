import logging
from typing import Annotated, Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..schemas.task import BatchSaveTasksRequest
from ..schemas.extraction import ExtractionRequest, ExtractionResponse
from ..services.extraction_repository import ExtractionError, ExtractionRepository
from ..services.extraction_services import (
    ExtractionError as ServiceExtractionError,
    ExtractionService,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Task Extraction"])


def get_extraction_service() -> ExtractionService:
    """Connect the separately implemented, authorized extraction backend here."""
    return ExtractionService()


def get_extraction_repository() -> ExtractionRepository:
    """Dependency injection for ExtractionRepository database connection."""
    return ExtractionRepository()


@router.post(
    "/extract",
    response_model=ExtractionResponse,
    responses={
        400: {
            "description": "Project has no extraction purposes or invalid configuration"
        },
        401: {"description": "Authentication required"},
        403: {"description": "Manager/channel administration access required"},
        404: {"description": "Channel or linked project not found"},
        409: {"description": "Conflicting extraction request"},
        413: {"description": "Message window exceeds the integration limit"},
        429: {"description": "Extraction provider rate limit exceeded"},
        502: {
            "description": "Extraction pipeline failed or returned invalid candidates"
        },
        503: {"description": "Extraction integration is not connected or unavailable"},
        504: {"description": "Extraction pipeline timed out"},
    },
)
def extract_tasks(
    request: ExtractionRequest,
    service: Annotated[ExtractionService, Depends(get_extraction_service)],
):
    """Return candidate tasks for manager review, without persistence or dispatch."""
    try:
        return service.extract(request)
    except (ExtractionError, ServiceExtractionError) as exc:
        headers = (
            {"Retry-After": str(exc.retry_after)}
            if exc.retry_after is not None
            else None
        )
        raise HTTPException(exc.status_code, exc.detail, headers=headers) from exc
    except Exception as exc:
        logger.exception("Task extraction request failed")
        raise HTTPException(500, "Unable to extract tasks from this channel.") from exc


@router.post(
    "/extract/save",
    response_model=List[Dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
    summary="Save approved extracted tasks to the database",
)
def save_extracted_tasks_endpoint(
    request: BatchSaveTasksRequest,
    repo: Annotated[ExtractionRepository, Depends(get_extraction_repository)],
):
    """
    Manager approves and saves extracted tasks to the database.
    Tasks are initialized with status 'pending-accept'.
    """
    with repo.connection() as conn:
        conn.autocommit = False
        try:
            created = repo.save_extracted_tasks(conn, request.project_id, request.tasks)
            conn.commit()
            return created
        except ExtractionError as exc:
            conn.rollback()
            raise HTTPException(exc.status_code, exc.detail) from exc
        except Exception as exc:
            conn.rollback()
            logger.exception("Failed to save extracted tasks")
            raise HTTPException(500, f"Database error: {str(exc)}") from exc


@router.get(
    "/projects/{project_id}/extracted-tasks",
    response_model=List[Dict[str, Any]],
    summary="Get project tasks from the database",
)
def get_extracted_tasks_endpoint(
    project_id: int,
    status: Optional[str] = Query(
        None, description="Filter by status, e.g., 'pending-accept', 'to-do'"
    ),
    repo: Annotated[ExtractionRepository, Depends(get_extraction_repository)] = None,
):
    """Query tasks belonging to a project (including attached resources)."""
    with repo.connection() as conn:
        try:
            return repo.get_project_tasks(conn, project_id, status)
        except ExtractionError as exc:
            raise HTTPException(exc.status_code, exc.detail) from exc
        except Exception as exc:
            logger.exception("Failed to query project tasks")
            raise HTTPException(500, f"Database error: {str(exc)}") from exc


# @router.get(
#     "/projects/{project_id}/members",
#     response_model=List[Dict[str, Any]],
#     summary="Lấy danh sách thành viên dự án để phục vụ gán task",
# )
# def get_project_members_endpoint(
#     project_id: int,
#     repo: Annotated[ExtractionRepository, Depends(get_extraction_repository)] = None,
# ):
#     """Lấy danh sách thành viên trong dự án từ Database."""
#     with repo.connection() as conn:
#         try:
#             return repo.get_project_members(conn, project_id)
#         except ExtractionError as exc:
#             raise HTTPException(exc.status_code, exc.detail) from exc
#         except Exception as exc:
#             logger.exception("Lỗi khi lấy thành viên dự án")
#             raise HTTPException(500, f"Lỗi cơ sở dữ liệu: {str(exc)}") from exc
