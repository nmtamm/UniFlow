import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Response, status
from google import genai
from pydantic import BaseModel, ConfigDict, Field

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
from ..services.organization.pending import GenerateProposal, PendingProposals
from ..services.ai.gemini import GeminiService
from ..utils.auth_token import get_current_user_id
from ..utils.config import GEMINI_API_KEYS

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Organize Tasks"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
CurrentUserId = Annotated[int, Depends(get_current_user_id)]

_SPRINT_PROPOSALS = PendingProposals("sprint")
_PURPOSE_PROPOSALS = PendingProposals("purpose")


class SprintDraftUpdate(SprintProposalDraft, GenerateProposal):
    pass


class PurposeDraftUpdate(PurposeProposalDraft, GenerateProposal):
    pass


class ProposalApply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(gt=0)


class ProposalApplyResult(BaseModel):
    status: Literal["not_persisted", "persisted"]


def _require_manager(user_id: int, project_id: int) -> None:
    OrganizationService().require_manager(user_id, project_id)


def _validate_sprint_dates(start_date: str, end_date: str) -> None:
    OrganizationService().validate_sprint_dates(start_date, end_date)


def _validate_new_sprint(target) -> None:
    if not target["name"].strip():
        raise HTTPException(422, "Sprint name is required.")
    _validate_sprint_dates(target["start_date"], target["end_date"])


def _validate_new_purpose(target) -> None:
    if not target["description"].strip():
        raise HTTPException(422, "Purpose description is required.")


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
        lambda: OrganizationService().create_sprint(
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
        lambda: OrganizationService().create_purpose(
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
        lambda: _SPRINT_PROPOSALS.assign_manually(
            project_id,
            payload.task_ids,
            lambda: OrganizationService().assign_tasks_to_sprint(
                project_id=project_id,
                sprint_id=payload.sprint_id,
                task_ids=payload.task_ids,
            ),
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
        lambda: _PURPOSE_PROPOSALS.assign_manually(
            project_id,
            payload.task_ids,
            lambda: OrganizationService().assign_tasks_to_purpose(
                project_id=project_id,
                purpose_id=payload.purpose_id,
                task_ids=payload.task_ids,
            ),
        )
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _read_draft(project_id, store, load_tasks):
    eligible_ids = {task["id"] for task in load_tasks(project_id)}
    return store.read(project_id, eligible_ids)


def _apply_draft(
    project_id, proposal_id, revision, store, load_tasks, load_targets, validate_new_target=None,
):
    def existing_ids():
        targets = load_targets(project_id)
        if targets is None:
            raise HTTPException(503, "Unable to verify proposal destinations.")
        return {target.id for target in targets}

    store.apply(
        project_id,
        proposal_id,
        revision,
        load_eligible_ids=lambda: {task["id"] for task in load_tasks(project_id)},
        load_existing_ids=existing_ids,
        validate_new_target=validate_new_target,
    )


def _save_draft(project_id, payload, store, load_tasks, load_targets):
    with store.serialized():
        tasks = load_tasks(project_id)
        return store.replace(
            project_id,
            payload.expected_proposal,
            payload.model_dump(),
            {task["id"] for task in tasks},
            {target.id for target in (load_targets(project_id) or [])},
        )


def _generate_draft(project_id, expected, store, load_tasks, generate):
    pending_ids = store.pending_task_ids(project_id, expected)
    tasks = load_tasks(project_id)
    candidates = [task for task in tasks if task["id"] not in pending_ids]
    if not candidates:
        return store.read(project_id, {task["id"] for task in tasks})
    if not GEMINI_API_KEYS:
        raise HTTPException(503, "AI suggestion service is not configured.")
    proposal = generate(genai.Client(api_key=GEMINI_API_KEYS[0]), candidates)
    if proposal is None:
        raise HTTPException(502, f"AI could not generate {store.kind} proposals.")
    with store.serialized():
        eligible_ids = {task["id"] for task in load_tasks(project_id)}
        return store.merge(project_id, expected, proposal.model_dump(), eligible_ids)


@router.get("/projects/{project_id}/sprint-proposals")
def get_sprint_proposal_endpoint(project_id: PathId, current_user_id: CurrentUserId):
    _require_manager(current_user_id, project_id)
    return _run_db_call(
        lambda: _read_draft(
            project_id, _SPRINT_PROPOSALS, OrganizationService().get_unsprinted_tasks
        )
    )


@router.put("/projects/{project_id}/sprint-proposals")
def save_sprint_proposal_endpoint(
    project_id: PathId, payload: SprintDraftUpdate, current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    return _run_db_call(lambda: _save_draft(
        project_id, payload, _SPRINT_PROPOSALS,
        OrganizationService().get_unsprinted_tasks, OrganizationService().get_project_sprints,
    ))


@router.post("/projects/{project_id}/sprint-proposals")
def create_sprint_proposal_endpoint(
    project_id: PathId, payload: GenerateProposal, current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)

    def generate(client, candidates):
        return GeminiService().propose_sprints_with_ai(
            client=client,
            existing_sprints=[
                s.model_dump() for s in (OrganizationService().get_project_sprints(project_id) or [])
            ],
            unsprinted_tasks=candidates,
        )

    return _run_db_call(lambda: _generate_draft(
        project_id, payload.expected_proposal, _SPRINT_PROPOSALS,
        OrganizationService().get_unsprinted_tasks, generate,
    ))


@router.post(
    "/projects/{project_id}/sprint-proposals/{proposal_id}/apply",
    response_model=ProposalApplyResult,
    summary="Apply an AI sprint proposal to the project",
)
def apply_sprint_proposal_endpoint(
    project_id: PathId,
    proposal_id: str,
    payload: ProposalApply,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    apply_status = _run_db_call(
        lambda: _apply_draft(
            project_id,
            proposal_id,
            payload.expected_revision,
            _SPRINT_PROPOSALS,
            OrganizationService().get_unsprinted_tasks,
            OrganizationService().get_project_sprints,
            _validate_new_sprint,
        )
    )
    # Switch returns once _apply_draft propagates the repository status after SQL commit.
    # return ProposalApplyResult(status=apply_status)
    return ProposalApplyResult(status="not_persisted")


@router.get("/projects/{project_id}/purpose-proposals")
def get_purpose_proposal_endpoint(project_id: PathId, current_user_id: CurrentUserId):
    _require_manager(current_user_id, project_id)
    return _run_db_call(
        lambda: _read_draft(
            project_id, _PURPOSE_PROPOSALS, OrganizationService().get_unpurposed_tasks
        )
    )


@router.put("/projects/{project_id}/purpose-proposals")
def save_purpose_proposal_endpoint(
    project_id: PathId, payload: PurposeDraftUpdate, current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    return _run_db_call(lambda: _save_draft(
        project_id, payload, _PURPOSE_PROPOSALS,
        OrganizationService().get_unpurposed_tasks, OrganizationService().get_project_purposes,
    ))


@router.post("/projects/{project_id}/purpose-proposals")
def create_purpose_proposal_endpoint(
    project_id: PathId, payload: GenerateProposal, current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)

    def generate(client, candidates):
        return GeminiService().propose_purposes_with_ai(
            client=client,
            existing_purposes=[
                p.model_dump() for p in (OrganizationService().get_project_purposes(project_id) or [])
            ],
            unpurposed_tasks=candidates,
        )
    return _run_db_call(lambda: _generate_draft(
        project_id, payload.expected_proposal, _PURPOSE_PROPOSALS,
        OrganizationService().get_unpurposed_tasks, generate,
    ))


@router.post(
    "/projects/{project_id}/purpose-proposals/{proposal_id}/apply",
    response_model=ProposalApplyResult,
    summary="Apply an AI purpose proposal to the project",
)
def apply_purpose_proposal_endpoint(
    project_id: PathId,
    proposal_id: str,
    payload: ProposalApply,
    current_user_id: CurrentUserId,
):
    _require_manager(current_user_id, project_id)
    apply_status = _run_db_call(
        lambda: _apply_draft(
            project_id,
            proposal_id,
            payload.expected_revision,
            _PURPOSE_PROPOSALS,
            OrganizationService().get_unpurposed_tasks,
            OrganizationService().get_project_purposes,
            _validate_new_purpose,
        )
    )
    # Switch returns once _apply_draft propagates the repository status after SQL commit.
    # return ProposalApplyResult(status=apply_status)
    return ProposalApplyResult(status="not_persisted")
