import logging
from math import ceil
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import JSONResponse
from google import genai
from pydantic import BaseModel, ConfigDict, Field, PositiveInt

from ..schemas.purpose import (
    Purpose,
    PurposeAssignmentRequest,
    PurposeCreate,
    PurposeProposalDraft,
)
from ..schemas.sprint import (
    Sprint,
    SprintAssignmentRequest,
    SprintCreate,
    SprintProposalDraft,
)
from ..services.organization.service import OrganizationService
from ..services.tasks.service import TaskService
from ..services.organization.proposals import Kind, ProposalPlan
from ..services.ai.feature import project_byo_enabled
from ..services.ai.project_runs import ProjectRuns
from ..services.projects.repository import ProjectSettingsError
from .project_ai_run_routes import get_project_ai_caller, get_project_runs, manual_ai_request
from ..error.organization import OrganizationError
from ..error.task import TaskError
from ..utils.config import GEMINI_API_KEYS

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Sprint & Purpose Management"])


class ProposalVersion(BaseModel):
    proposal_id: str
    revision: int = Field(gt=0)


class GenerateProposal(BaseModel):
    expected_proposal: ProposalVersion | None = None


class SprintDraftUpdate(SprintProposalDraft, GenerateProposal):
    removed_sprint_ids: list[PositiveInt] = Field(default_factory=list)


class PurposeDraftUpdate(PurposeProposalDraft, GenerateProposal):
    removed_purpose_ids: list[PositiveInt] = Field(default_factory=list)


class ProposalApply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(gt=0)


class ProposalApplyResult(BaseModel):
    status: Literal["not_persisted", "persisted"]


async def _require_manager(user_id: int, project_id: int) -> None:
    try:
        await OrganizationService().require_manager(user_id, project_id)
    except OrganizationError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc


async def _load_plan(project_id: int, kind: Kind):
    try:
        return await ProposalPlan.load(
            project_id, kind, OrganizationService(), TaskService()
        )
    except TaskError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc


async def _generate(
    project_id: int, kind: Kind, user_id: int, caller_id: int | None, runs: ProjectRuns
):
    byo = project_byo_enabled()
    if byo and caller_id != user_id:
        raise HTTPException(403, "You cannot start an AI request as another user.")
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, kind)
    await plan.clear_personal_pending()
    candidates = plan.remaining()
    if not candidates:
        return plan.response()
    if byo:
        try:
            outcome = await runs.run_proposal(plan, user_id=user_id)
        except ProjectSettingsError as exc:
            raise HTTPException(exc.status_code, exc.detail) from exc
        except Exception:
            raise HTTPException(503, "Project AI is temporarily unavailable.") from None
        if outcome.status == "completed":
            return (await _load_plan(project_id, kind)).response()
        headers = {}
        if outcome.retry_at is not None:
            seconds = max(1, ceil((outcome.retry_at - runs.now()).total_seconds()))
            headers["Retry-After"] = str(seconds)
        if outcome.reason in ("busy", "cooldown") or (
            outcome.reason == "shared_ai_unavailable" and outcome.retry_at is not None
        ):
            status_code = 429
        elif outcome.reason in ("ai_key_rejected", "ai_provider_failed", "invalid_output"):
            status_code = 502
        else:
            status_code = 503
        return JSONResponse(
            status_code=status_code,
            content={"detail": outcome.message, "code": outcome.reason},
            headers=headers,
        )

    return await _generate_legacy(plan, candidates)


async def _generate_legacy(plan: ProposalPlan, candidates):
    project_id, kind = plan.project_id, plan.kind
    for api_key in GEMINI_API_KEYS:
        try:
            client = genai.Client(
                api_key=api_key,
                http_options={"timeout": 25000, "retry_options": {"attempts": 1}},
            )
            if kind == "sprint":
                result = await plan.service.create_sprint_proposal(
                    client=client,
                    project_id=project_id,
                    unsprinted_tasks=candidates,
                    existing_sprints=list(plan.targets.values()),
                )
            else:
                result = await plan.service.create_purpose_proposal(
                    client=client,
                    project_id=project_id,
                    unpurposed_tasks=candidates,
                    existing_purposes=list(plan.targets.values()),
                )
        except HTTPException:
            raise
        except Exception:
            logger.exception(
                "Failed to generate %s suggestions for project %s", kind, project_id
            )
            continue
        if result is not None:
            return (await _load_plan(project_id, kind)).response()
    raise HTTPException(502, f"Failed to generate {kind} suggestions.")


def _validate_sprint_dates(start_date: str, end_date: str) -> None:
    OrganizationService().validate_sprint_dates(start_date, end_date)


@router.post(
    "/{user_id}/projects/{project_id}/sprints",
    response_model=Sprint,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new sprint for a project (Manager only)",
)
async def create_sprint_endpoint(
    project_id: int,
    payload: SprintCreate,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Sprint name is required.")
    _validate_sprint_dates(payload.start_date, payload.end_date)
    return await OrganizationService().create_sprint(
        project_id=project_id,
        name=name,
        description=payload.description.strip() if payload.description else None,
        start_date=payload.start_date,
        end_date=payload.end_date,
    )


@router.post(
    "/{user_id}/projects/{project_id}/purposes",
    response_model=Purpose,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new purpose for a project (Manager only)",
)
async def create_purpose_endpoint(
    project_id: int,
    payload: PurposeCreate,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    description = payload.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="Purpose description is required.")
    return await OrganizationService().create_purpose(
        project_id=project_id,
        description=description,
    )


@router.post(
    "/{user_id}/projects/{project_id}/sprint-assignments",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Assign selected tasks to a sprint",
)
async def assign_sprint_endpoint(
    project_id: int,
    payload: SprintAssignmentRequest,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, "sprint")
    await plan.assign({i: payload.sprint_id for i in payload.task_ids}, manual=True)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{user_id}/projects/{project_id}/purpose-assignments",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Assign selected tasks to a purpose",
)
async def assign_purpose_endpoint(
    project_id: int,
    payload: PurposeAssignmentRequest,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, "purpose")
    await plan.assign({i: payload.purpose_id for i in payload.task_ids}, manual=True)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{user_id}/projects/{project_id}/sprint-proposals",
    summary="Get AI sprint proposal for a project",
)
async def get_sprint_proposal_endpoint(
    project_id: int,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    return (await _load_plan(project_id, "sprint")).response()


@router.put(
    "/{user_id}/projects/{project_id}/sprint-proposals",
    summary="Save a draft of AI sprint proposal",
)
async def save_sprint_proposal_endpoint(
    project_id: int,
    payload: SprintDraftUpdate,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, "sprint")
    updates = await plan.save(
        payload.assignments, payload.sprints, payload.removed_sprint_ids
    )
    saved = await _load_plan(project_id, "sprint")
    saved.verify_saved(updates, payload.removed_sprint_ids)
    return saved.response()


@router.post(
    "/{user_id}/projects/{project_id}/sprint-proposals",
    summary="Generate an AI sprint proposal for a project",
)
async def create_sprint_proposal_endpoint(
    project_id: int,
    payload: GenerateProposal,
    user_id: int,
    caller_id: Annotated[int | None, Depends(get_project_ai_caller)],
    runs: Annotated[ProjectRuns, Depends(get_project_runs)],
):
    with manual_ai_request(user_id, project_id, "sprint"):
        return await _generate(project_id, "sprint", user_id, caller_id, runs)


@router.post(
    "/{user_id}/projects/{project_id}/sprint-proposals/{proposal_id}/apply",
    response_model=ProposalApplyResult,
    summary="Apply an AI sprint proposal to the project",
)
async def apply_sprint_proposal_endpoint(
    project_id: int,
    proposal_id: str,
    payload: ProposalApply,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, "sprint")
    await plan.apply()
    return ProposalApplyResult(status="persisted")


@router.get(
    "/{user_id}/projects/{project_id}/purpose-proposals",
    summary="Get AI purpose proposal for a project",
)
async def get_purpose_proposal_endpoint(project_id: int, user_id: int):
    await _require_manager(user_id, project_id)
    return (await _load_plan(project_id, "purpose")).response()


@router.put(
    "/{user_id}/projects/{project_id}/purpose-proposals",
    summary="Save a draft of AI purpose proposal",
)
async def save_purpose_proposal_endpoint(
    project_id: int,
    payload: PurposeDraftUpdate,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, "purpose")
    updates = await plan.save(
        payload.assignments, payload.purposes, payload.removed_purpose_ids
    )
    saved = await _load_plan(project_id, "purpose")
    saved.verify_saved(updates, payload.removed_purpose_ids)
    return saved.response()


@router.post("/{user_id}/projects/{project_id}/purpose-proposals")
async def create_purpose_proposal_endpoint(
    project_id: int,
    payload: GenerateProposal,
    user_id: int,
    caller_id: Annotated[int | None, Depends(get_project_ai_caller)],
    runs: Annotated[ProjectRuns, Depends(get_project_runs)],
):
    with manual_ai_request(user_id, project_id, "purpose"):
        return await _generate(project_id, "purpose", user_id, caller_id, runs)


@router.post(
    "/{user_id}/projects/{project_id}/purpose-proposals/{proposal_id}/apply",
    response_model=ProposalApplyResult,
    summary="Apply an AI purpose proposal to the project",
)
async def apply_purpose_proposal_endpoint(
    project_id: int,
    proposal_id: str,
    payload: ProposalApply,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    plan = await _load_plan(project_id, "purpose")
    await plan.apply()
    return ProposalApplyResult(status="persisted")


@router.get(
    "/{user_id}/projects/{project_id}/sprints", summary="Get sprints of a project"
)
async def get_project_sprints_router(
    user_id: int,
    project_id: int,
):
    try:
        groups = await OrganizationService().get_project_sprints(project_id)
        return [item for item in groups if not item.is_proposed]
    except Exception as e:
        logger.error(
            f"Error retrieving sprints for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve sprints.")


@router.get(
    "/{user_id}/projects/{project_id}/sprint-ids", summary="Get sprint IDs of a project"
)
async def get_project_sprint_ids_router(
    user_id: int,
    project_id: int,
):
    try:
        sprints = await OrganizationService().get_project_sprints(project_id)
        return [sprint.id for sprint in (sprints or []) if not sprint.is_proposed]
    except Exception as e:
        logger.error(
            f"Error retrieving sprint IDs for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve sprint IDs.")


@router.get(
    "/{user_id}/projects/{project_id}/purposes", summary="Get purposes of a project"
)
async def get_project_purposes_router(
    user_id: int,
    project_id: int,
):
    try:
        groups = await OrganizationService().get_project_purposes(project_id)
        return [item for item in groups if not item.is_proposed]
    except Exception as e:
        logger.error(
            f"Error retrieving purposes for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purposes.")


@router.get(
    "/{user_id}/projects/{project_id}/purpose-ids",
    summary="Get purpose IDs of a project",
)
async def get_project_purpose_ids_router(
    user_id: int,
    project_id: int,
):
    try:
        purposes = await OrganizationService().get_project_purposes(project_id)
        return [purpose.id for purpose in (purposes or []) if not purpose.is_proposed]
    except Exception as e:
        logger.error(
            f"Error retrieving purpose IDs for user in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purpose IDs.")
