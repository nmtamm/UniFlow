import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from ..schemas.extraction import ExtractionRequest, ExtractionResponse
from ..services.extraction_services import ExtractionError, ExtractionService


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Task Extraction"])


def get_extraction_service():
    """Connect the separately implemented, authorized extraction backend here."""
    return ExtractionService()


@router.post(
    "/extract",
    response_model=ExtractionResponse,
    responses={
        400: {"description": "Project has no extraction purposes or invalid configuration"},
        401: {"description": "Authentication required"},
        403: {"description": "Manager/channel administration access required"},
        404: {"description": "Channel or linked project not found"},
        409: {"description": "Conflicting extraction request"},
        413: {"description": "Message window exceeds the integration limit"},
        429: {"description": "Extraction provider rate limit exceeded"},
        502: {"description": "Extraction pipeline failed or returned invalid candidates"},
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
    except ExtractionError as exc:
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
        raise HTTPException(exc.status_code, exc.detail, headers=headers) from exc
    except Exception as exc:
        logger.exception("Task extraction request failed")
        raise HTTPException(500, "Unable to extract tasks from this channel.") from exc
