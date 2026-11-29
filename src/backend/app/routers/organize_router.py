import logging
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Response, status
from google import genai

from ..schemas.purpose import (
    Purpose,
    PurposeAssignmentRequest,
    PurposeCreate,
    PurposeProposal,
    PurposeProposalDraft,
)
from ..schemas.sprint import (
    Sprint,
    SprintAssignmentRequest,
    SprintCreate,
    SprintProposal,
    SprintProposalDraft,
)
from ..services import database_services, gemini_services
from ..utils.auth_token import get_current_user_id
from ..utils.config import GEMINI_API_KEYS

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Organize Tasks"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
CurrentUserId = Annotated[int, Depends(get_current_user_id)]

# In-memory storage for active AI proposals to validate on apply (without requiring database DDL)
_ACTIVE_SPRINT_PROPOSALS: dict[str, dict[str, Any]] = {}
_ACTIVE_PURPOSE_PROPOSALS: dict[str, dict[str, Any]] = {}


def _require_manager(user_id: int, project_id: int) -> None:
    role = database_services.get_role(user_id, project_id)
    if not role or role.lower() != "manager":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only project managers are authorized to organize tasks.",
        )


def _validate_sprint_dates(start_date: str, end_date: str) -> None:
    try:
        start = date.fromisoformat(start_date[:10])
        end = date.fromisoformat(end_date[:10])
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Sprint dates must be valid YYYY-MM-DD values.",
        ) from exc
    if end < start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End date must be on or after start date.",
        )


def _run_db_call(fn):
    try:
        return fn()
    except NotImplementedError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Organize tasks operation failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to process organize tasks request.",
        ) from exc


@router.post(
    "/projects/{project_id}/sprints",
    response_model=Sprint,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new sprint for a project (Manager only)",
)
def create_sprint_endpoint(
    project_id: PathId,
    payload: SprintCreate,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Sprint name is required.")
    _validate_sprint_dates(payload.start_date, payload.end_date)
    return _run_db_call(
        lambda: database_services.create_sprint(
            project_id=project_id,
            name=name,
            description=payload.description.strip() if payload.description else None,
            start_date=payload.start_date,
            end_date=payload.end_date,
        )
    )


@router.post(
    "/projects/{project_id}/purposes",
    response_model=Purpose,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new purpose for a project (Manager only)",
)
def create_purpose_endpoint(
    project_id: PathId,
    payload: PurposeCreate,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    description = payload.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="Purpose description is required.")
    return _run_db_call(
        lambda: database_services.create_purpose(
            project_id=project_id,
            description=description,
        )
    )


@router.post(
    "/projects/{project_id}/sprint-assignments",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Assign selected tasks to a sprint",
)
def assign_sprint_endpoint(
    project_id: PathId,
    payload: SprintAssignmentRequest,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    _run_db_call(
        lambda: database_services.assign_tasks_to_sprint(
            project_id=project_id,
            sprint_id=payload.sprint_id,
            task_ids=payload.task_ids,
        )
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/projects/{project_id}/purpose-assignments",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Assign selected tasks to a purpose",
)
def assign_purpose_endpoint(
    project_id: PathId,
    payload: PurposeAssignmentRequest,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    _run_db_call(
        lambda: database_services.assign_tasks_to_purpose(
            project_id=project_id,
            purpose_id=payload.purpose_id,
            task_ids=payload.task_ids,
        )
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/projects/{project_id}/sprint-proposals",
    response_model=SprintProposal,
    summary="Use AI to propose sprint assignments for unsprinted tasks",
)
def create_sprint_proposal_endpoint(
    project_id: PathId,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)

    def _generate():
        existing = database_services.get_project_sprints(project_id) or []
        unsprinted = database_services.get_unsprinted_tasks(project_id)
        if not unsprinted:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No unsprinted tasks available for proposal.",
            )
        client = genai.Client(api_key=GEMINI_API_KEYS[0])
        proposal = gemini_services.propose_sprints_with_ai(
            client=client,
            existing_sprints=[s.model_dump() for s in existing],
            unsprinted_tasks=unsprinted,
        )
        if proposal is None:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="AI could not generate sprint proposals.",
            )
        _ACTIVE_SPRINT_PROPOSALS[proposal.proposal_id] = {
            "project_id": project_id,
            "proposal": proposal,
        }
        return proposal

    return _run_db_call(_generate)


@router.post(
    "/projects/{project_id}/sprint-proposals/{proposal_id}/apply",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Apply an AI sprint proposal to the project",
)
def apply_sprint_proposal_endpoint(
    project_id: PathId,
    proposal_id: str,
    payload: SprintProposalDraft,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    cached = _ACTIVE_SPRINT_PROPOSALS.get(proposal_id)
    if cached is not None and cached.get("project_id") != project_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The sprint proposal is out of date or belongs to another project.",
        )
    for item in payload.sprints:
        _validate_sprint_dates(item.start_date, item.end_date)
    _run_db_call(
        lambda: database_services.apply_sprint_proposal_to_db(
            project_id=project_id,
            sprints=[s.model_dump() for s in payload.sprints],
            assignments=[a.model_dump() for a in payload.assignments],
        )
    )
    _ACTIVE_SPRINT_PROPOSALS.pop(proposal_id, None)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/projects/{project_id}/purpose-proposals",
    response_model=PurposeProposal,
    summary="Use AI to propose purpose assignments for unpurposed tasks",
)
def create_purpose_proposal_endpoint(
    project_id: PathId,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)

    def _generate():
        existing = database_services.get_project_purposes(project_id) or []
        unpurposed = database_services.get_unpurposed_tasks(project_id)
        if not unpurposed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No unpurposed tasks available for proposal.",
            )
        client = genai.Client(api_key=GEMINI_API_KEYS[0])
        proposal = gemini_services.propose_purposes_with_ai(
            client=client,
            existing_purposes=[p.model_dump() for p in existing],
            unpurposed_tasks=unpurposed,
        )
        if proposal is None:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="AI could not generate purpose proposals.",
            )
        _ACTIVE_PURPOSE_PROPOSALS[proposal.proposal_id] = {
            "project_id": project_id,
            "proposal": proposal,
        }
        return proposal

    return _run_db_call(_generate)


@router.post(
    "/projects/{project_id}/purpose-proposals/{proposal_id}/apply",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Apply an AI purpose proposal to the project",
)
def apply_purpose_proposal_endpoint(
    project_id: PathId,
    proposal_id: str,
    payload: PurposeProposalDraft,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    cached = _ACTIVE_PURPOSE_PROPOSALS.get(proposal_id)
    if cached is not None and cached.get("project_id") != project_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The purpose proposal is out of date or belongs to another project.",
        )
    _run_db_call(
        lambda: database_services.apply_purpose_proposal_to_db(
            project_id=project_id,
            purposes=[p.model_dump() for p in payload.purposes],
            assignments=[a.model_dump() for a in payload.assignments],
        )
    )
    _ACTIVE_PURPOSE_PROPOSALS.pop(proposal_id, None)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
