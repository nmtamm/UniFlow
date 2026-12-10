import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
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
from ..services.ai.gemini import GeminiService
from ..services.organization.pending import GenerateProposal, PendingProposals
from ..services.organization.service import OrganizationService
from ..services.tasks.service import TaskService
from ..services.projects.service import ProjectService
from ..utils.config import GEMINI_API_KEYS

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Sprint & Purpose Management"])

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


async def _require_manager(user_id: int, project_id: int) -> None:
    await OrganizationService().require_manager(user_id, project_id)


def _validate_sprint_dates(start_date: str, end_date: str) -> None:
    OrganizationService().validate_sprint_dates(start_date, end_date)


def _validate_new_sprint(target: dict) -> None:
    if not target["name"].strip():
        raise HTTPException(422, "Sprint name is required.")
    _validate_sprint_dates(target["start_date"], target["end_date"])


def _validate_new_purpose(target: dict) -> None:
    if not target["description"].strip():
        raise HTTPException(422, "Purpose description is required.")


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

    async def write_tasks() -> None:
        await OrganizationService().assign_tasks_to_sprint(
            project_id=project_id,
            sprint_id=payload.sprint_id,
            task_ids=payload.task_ids,
        )

    await _SPRINT_PROPOSALS.assign_manually(
        project_id,
        payload.task_ids,
        write_tasks,
    )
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

    async def write_tasks() -> None:
        await OrganizationService().assign_tasks_to_purpose(
            project_id=project_id,
            purpose_id=payload.purpose_id,
            task_ids=payload.task_ids,
        )

    await _PURPOSE_PROPOSALS.assign_manually(
        project_id,
        payload.task_ids,
        write_tasks,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _eligible_task_ids(tasks: list[dict] | None) -> set[int]:
    return {task.id for task in (tasks or [])}


def _existing_target_ids(targets: list | None) -> set[int]:
    if targets is None:
        raise HTTPException(503, "Unable to verify proposal destinations.")
    return {target.id for target in targets}


def _read_draft(project_id: int, store: PendingProposals, tasks: list[dict] | None):
    return store.read(project_id, _eligible_task_ids(tasks))


def _save_draft(
    project_id: int,
    payload,
    store: PendingProposals,
    tasks: list[dict] | None,
    targets: list | None,
):
    eligible_ids = _eligible_task_ids(tasks)
    existing_ids = {target.id for target in (targets or [])}
    return store.replace(
        project_id,
        payload.expected_proposal,
        payload.model_dump(),
        eligible_ids,
        existing_ids,
    )


async def _generate_draft(
    project_id: int,
    expected,
    store: PendingProposals,
    tasks: list[dict] | None,
    generate_fn,
):
    task_list = tasks or []
    eligible_ids = _eligible_task_ids(task_list)
    pending_ids = store.pending_task_ids(project_id, expected)
    candidates = [task for task in task_list if task.id not in pending_ids]
    if not candidates:
        return store.read(project_id, eligible_ids)
    if not GEMINI_API_KEYS:
        raise HTTPException(503, "AI suggestion service is not configured.")

    proposal = await generate_fn(genai.Client(api_key=GEMINI_API_KEYS[0]), candidates)
    if proposal is None:
        raise HTTPException(502, f"AI could not generate {store.kind} proposals.")

    return store.merge(project_id, expected, proposal.model_dump(), eligible_ids)


async def _apply_draft(
    project_id: int,
    proposal_id: str,
    revision: int,
    store: PendingProposals,
    tasks: list[dict] | None,
    targets: list | None,
    validate_new_target=None,
) -> Literal["not_persisted", "persisted"]:
    eligible_ids = _eligible_task_ids(tasks)
    existing_ids = _existing_target_ids(targets)
    return await store.apply(
        project_id,
        proposal_id,
        revision,
        eligible_ids=eligible_ids,
        existing_ids=existing_ids,
        validate_new_target=validate_new_target,
    )


@router.get("/{user_id}/projects/{project_id}/sprint-proposals")
async def get_sprint_proposal_endpoint(
    project_id: int,
    user_id: int,
):
    try:
        await _require_manager(user_id, project_id)

        # Get proposed sprints
        sprints = await OrganizationService().get_project_sprints(project_id)
        proposed_sprints = [sprint for sprint in sprints if sprint.is_proposed]

        # Get proposed assignments
        raw_assignments = await OrganizationService().get_proposal_assignments(
            sprint_id=True, purpose_id=False
        )
        assigned_sprint_ids = {
            assignment["sprint_id"]
            for assignment in raw_assignments
            if assignment["sprint_id"] is not None
        }

        relevant_sprints = [
            sprint
            for sprint in sprints
            if sprint.is_proposed or sprint.id in assigned_sprint_ids
        ]

        sprint_definitions = [
            {
                "sprint_key": (
                    f"{sprint.id}" if sprint.is_proposed else f"{sprint.id}"
                ),
                "sprint_id": sprint.id,
                "name": sprint.name,
                "description": sprint.description,
                "start_date": sprint.start_date,
                "end_date": sprint.end_date,
            }
            for sprint in relevant_sprints
        ]

        assignments = [
            {
                "task_id": assignment["task_id"],
                "sprint_key": (
                    f"{assignment['sprint_id']}"
                    if assignment["sprint_id"] is not None
                    else None
                ),
            }
            for assignment in raw_assignments
        ]

        return {
            "proposal": {
                "proposal_id": "...",  # Retrieve your actual proposal ID
                "revision": 1,  # Retrieve your actual revision
                "sprints": sprint_definitions,
                "assignments": assignments,
            },
            "remaining_task_count": len(raw_assignments),
        }

    except Exception:
        logger.exception("Error retrieving sprint proposals")
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve sprint proposals.",
        )


@router.put("/{user_id}/projects/{project_id}/sprint-proposals")
async def save_sprint_proposal_endpoint(
    project_id: int,
    payload: SprintDraftUpdate,
    user_id: int,
):
    # Step 1: Verify that the user is a manager of the project
    await _require_manager(user_id, project_id)

    # # Step 2: Promote sprint proposal
    # proposed_sprints = payload.sprints or []
    # proposed_sprint_ids = [sprint.sprint_id for sprint in proposed_sprints]

    # # Step 3: Update task assignments based on the proposal
    # assignments = payload.assignments or []

    # for assignment in assignments:
    #     await TaskService().update_task_sprint_id(
    #         task_id=assignment.task_id,
    #         sprint_id=int(assignment.sprint_key),
    #     )


@router.post("/{user_id}/projects/{project_id}/sprint-proposals")
async def create_sprint_proposal_endpoint(
    project_id: int,
    payload: GenerateProposal,
    user_id: int,
):
    # Step 1: Verify that the user is a manager of the project
    await _require_manager(user_id, project_id)

    # Step 2: Get unsprinted tasks and existing sprints for the project
    unsprinted_tasks = await OrganizationService().get_unsprinted_tasks(project_id)
    sprints = await OrganizationService().get_project_sprints(project_id)

    # Step 3:
    for index, api_key in enumerate(GEMINI_API_KEYS):
        try:
            result = await OrganizationService().create_sprint_proposal(
                client=genai.Client(api_key=api_key),
                unsprinted_tasks=unsprinted_tasks,
                existing_sprints=sprints,
                project_id=project_id,
            )
            if result is not None:
                logger.info(
                    f"Successfully generated sprint proposal for project {project_id} using GEMINI_API_KEY_{index + 1}"
                )
                return await get_sprint_proposal_endpoint(project_id, user_id)
        except Exception as e:
            logger.error(
                f"Error generating sprint proposal for project {project_id} using GEMINI_API_KEY_{index + 1}: {e}"
            )
            logger.exception("Exception details:", exc_info=True)
            continue
    logger.error(
        f"Failed to generate sprint proposal for project {project_id} using all available GEMINI_API_KEYS."
    )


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
    unsprinted_tasks = await OrganizationService().get_unsprinted_tasks(project_id)
    sprints = await OrganizationService().get_project_sprints(project_id)
    apply_status = _apply_draft(
        project_id,
        proposal_id,
        payload.expected_revision,
        _SPRINT_PROPOSALS,
        unsprinted_tasks,
        sprints,
        _validate_new_sprint,
    )
    return ProposalApplyResult(status=apply_status)


@router.get("/{user_id}/projects/{project_id}/purpose-proposals")
async def get_purpose_proposal_endpoint(project_id: int, user_id: int):
    await _require_manager(user_id, project_id)
    unpurposed_tasks = await OrganizationService().get_unpurposed_tasks(project_id)
    return _read_draft(project_id, _PURPOSE_PROPOSALS, unpurposed_tasks)


@router.put("/{user_id}/projects/{project_id}/purpose-proposals")
async def save_purpose_proposal_endpoint(
    project_id: int,
    payload: PurposeDraftUpdate,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    unpurposed_tasks = await OrganizationService().get_unpurposed_tasks(project_id)
    purposes = await OrganizationService().get_project_purposes(project_id)
    return _save_draft(
        project_id,
        payload,
        _PURPOSE_PROPOSALS,
        unpurposed_tasks,
        purposes,
    )


@router.post("/{user_id}/projects/{project_id}/purpose-proposals")
async def create_purpose_proposal_endpoint(
    project_id: int,
    payload: GenerateProposal,
    user_id: int,
):
    await _require_manager(user_id, project_id)
    unpurposed_tasks = await OrganizationService().get_unpurposed_tasks(project_id)
    purposes = await OrganizationService().get_project_purposes(project_id)

    async def generate(client, candidates):
        return GeminiService().propose_purposes_with_ai(
            client=client,
            existing_purposes=[p.model_dump() for p in (purposes or [])],
            unpurposed_tasks=candidates,
        )

    return await _generate_draft(
        project_id,
        payload.expected_proposal,
        _PURPOSE_PROPOSALS,
        unpurposed_tasks,
        generate,
    )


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
    unpurposed_tasks = await OrganizationService().get_unpurposed_tasks(project_id)
    purposes = await OrganizationService().get_project_purposes(project_id)
    apply_status = await _apply_draft(
        project_id,
        proposal_id,
        payload.expected_revision,
        _PURPOSE_PROPOSALS,
        unpurposed_tasks,
        purposes,
        _validate_new_purpose,
    )
    return ProposalApplyResult(status=apply_status)


@router.get(
    "/{user_id}/projects/{project_id}/sprints", summary="Get sprints of a project"
)
async def get_project_sprints_router(
    user_id: int,
    project_id: int,
):
    try:
        return await OrganizationService().get_project_sprints(project_id)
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
        return [sprint.id for sprint in (sprints or [])]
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
        return await OrganizationService().get_project_purposes(project_id)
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
        return [purpose.id for purpose in (purposes or [])]
    except Exception as e:
        logger.error(
            f"Error retrieving purpose IDs for user in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purpose IDs.")
