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
from ..services.organization.service import OrganizationService
from ..services.tasks.service import TaskService
from ..services.projects.service import ProjectService
from ..utils.config import GEMINI_API_KEYS

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Sprint & Purpose Management"])


class ProposalVersion(BaseModel):
    proposal_id: str
    revision: int = Field(gt=0)


class GenerateProposal(BaseModel):
    expected_proposal: ProposalVersion | None = None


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

    if payload.sprint_id is None:
        raise HTTPException(422, "sprint_id is required for assignment.")

    task_ids = payload.task_ids
    if not task_ids:
        raise HTTPException(422, "At least one task_id is required for assignment.")

    for task_id in task_ids:
        await TaskService().update_task_sprint_id(
            task_id=task_id, sprint_id=payload.sprint_id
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

    purpose_id = payload.purpose_id
    if purpose_id is None:
        raise HTTPException(422, "purpose_id is required for assignment.")

    if not payload.task_ids:
        raise HTTPException(422, "At least one task_id is required for assignment.")

    for task_id in payload.task_ids:
        await TaskService().update_task_purpose_id(
            task_id=task_id, purpose_id=purpose_id
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{user_id}/projects/{project_id}/sprint-proposals")
async def get_sprint_proposal_endpoint(
    project_id: int,
    user_id: int,
):
    try:
        await _require_manager(user_id, project_id)

        # Get proposed sprints
        sprints = await OrganizationService().get_project_sprints(project_id)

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

    # Step 2: Add or update the sprint proposal in the store
    assignments = payload.assignments or []
    if not assignments:
        raise HTTPException(422, "At least one assignment is required.")

    # Remove "sprint-" prefix from sprint_key to get the actual sprint_id and turn into int
    sprint_ids = {
        int(assignment.sprint_key.split("-")[1])
        for assignment in assignments
        if assignment.sprint_key
    }

    for sprint_id in sprint_ids:
        try:
            await OrganizationService().add_or_update_proposal(
                sprint_id=sprint_id,
                purpose_id=None,
                task_ids=[
                    assignment.task_id
                    for assignment in assignments
                    if assignment.sprint_key
                    and int(assignment.sprint_key.split("-")[1]) == sprint_id
                ],
            )
        except Exception as e:
            logger.error(
                f"Error saving sprint proposal for project {project_id}, sprint {sprint_id}: {e}"
            )
            logger.exception("Exception details:", exc_info=True)
            raise HTTPException(
                status_code=500,
                detail=f"Failed to save sprint proposal for sprint {sprint_id}.",
            )
    return await get_sprint_proposal_endpoint(project_id, user_id)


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
    # Step 1: Verify that the user is a manager of the project
    await _require_manager(user_id, project_id)

    # Step 2: Update sprint_id of tasks
    assignments = await OrganizationService().get_proposal_assignments(
        sprint_id=True, purpose_id=False
    )

    for assignment in assignments:
        if assignment["sprint_id"] is not None:
            try:
                await TaskService().update_task_sprint_id(
                    task_id=assignment["task_id"], sprint_id=assignment["sprint_id"]
                )
            except Exception as e:
                logger.error(
                    f"Error applying sprint proposal for project {project_id}, sprint {assignment['sprint_id']}: {e}"
                )
                logger.exception("Exception details:", exc_info=True)
                raise HTTPException(
                    status_code=500,
                    detail=f"Failed to apply sprint proposal for sprint {assignment['sprint_id']}.",
                )

    # Step 3: Update sprint proposed status for sprints
    used_sprint_ids = [
        assignment["sprint_id"]
        for assignment in assignments
        if assignment["sprint_id"] is not None
    ]
    for sprint_id in used_sprint_ids:
        await OrganizationService().update_sprint_proposed_status(
            sprint_id=sprint_id, is_proposed=False
        )

    # Delete temporary sprint proposal
    await OrganizationService().delete_proposal(
        task_id=None, sprint=True, purpose=False
    )

    return ProposalApplyResult(status="persisted")


@router.get("/{user_id}/projects/{project_id}/purpose-proposals")
async def get_purpose_proposal_endpoint(project_id: int, user_id: int):
    try:
        await _require_manager(user_id, project_id)

        # Get proposed purposes
        purposes = await OrganizationService().get_project_purposes(project_id)

        # Get proposed assignments
        raw_assignments = await OrganizationService().get_proposal_assignments(
            sprint_id=False, purpose_id=True
        )

        assigned_purpose_ids = {
            assignment["purpose_id"]
            for assignment in raw_assignments
            if assignment["purpose_id"] is not None
        }

        relevant_purposes = [
            purpose
            for purpose in purposes
            if purpose.is_proposed or purpose.id in assigned_purpose_ids
        ]

        purpose_definitions = [
            {
                "purpose_key": (
                    f"{purpose.id}" if purpose.is_proposed else f"{purpose.id}"
                ),
                "purpose_id": purpose.id,
                "description": purpose.description,
            }
            for purpose in relevant_purposes
        ]
        assignments = [
            {
                "task_id": assignment["task_id"],
                "purpose_key": (
                    f"{assignment['purpose_id']}"
                    if assignment["purpose_id"] is not None
                    else None
                ),
            }
            for assignment in raw_assignments
        ]
        return {
            "proposal": {
                "proposal_id": "...",  # Retrieve your actual proposal ID
                "revision": 1,  # Retrieve your actual revision
                "purposes": purpose_definitions,
                "assignments": assignments,
            },
            "remaining_task_count": len(raw_assignments),
        }
    except Exception:
        logger.exception("Error retrieving purpose proposals")
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve purpose proposals.",
        )


@router.put("/{user_id}/projects/{project_id}/purpose-proposals")
async def save_purpose_proposal_endpoint(
    project_id: int,
    payload: PurposeDraftUpdate,
    user_id: int,
):
    # Step 1: Verify that the user is a manager of the project
    await _require_manager(user_id, project_id)

    # Step 2: Add or update the purpose proposal in the store
    assignments = payload.assignments or []
    if not assignments:
        raise HTTPException(422, "At least one assignment is required.")

    # Remove "purpose-" prefix from purpose_key to get the actual purpose_id and turn into int
    purpose_ids = {
        int(assignment.purpose_key)
        for assignment in assignments
        if assignment.purpose_key
    }

    for purpose_id in purpose_ids:
        try:
            await OrganizationService().add_or_update_proposal(
                sprint_id=None,
                purpose_id=purpose_id,
                task_ids=[
                    assignment.task_id
                    for assignment in assignments
                    if assignment.purpose_key
                    and int(assignment.purpose_key) == purpose_id
                ],
            )
        except Exception as e:
            logger.error(
                f"Error saving purpose proposal for project {project_id}, purpose {purpose_id}: {e}"
            )
            logger.exception("Exception details:", exc_info=True)
            raise HTTPException(
                status_code=500,
                detail=f"Failed to save purpose proposal for purpose {purpose_id}.",
            )
    return await get_purpose_proposal_endpoint(project_id, user_id)


@router.post("/{user_id}/projects/{project_id}/purpose-proposals")
async def create_purpose_proposal_endpoint(
    project_id: int,
    payload: GenerateProposal,
    user_id: int,
):
    # Step 1: Verify that the user is a manager of the project
    await _require_manager(user_id, project_id)

    # Step 2: Get unpurposed tasks and existing purposes for the project
    unpurposed_tasks = await OrganizationService().get_unpurposed_tasks(project_id)
    purposes = await OrganizationService().get_project_purposes(project_id)

    # Step 3:
    for index, api_key in enumerate(GEMINI_API_KEYS):
        try:
            result = await OrganizationService().create_purpose_proposal(
                client=genai.Client(api_key=api_key),
                unpurposed_tasks=unpurposed_tasks,
                existing_purposes=purposes,
                project_id=project_id,
            )
            if result is not None:
                logger.info(
                    f"Successfully generated purpose proposal for project {project_id} using GEMINI_API_KEY_{index + 1}"
                )
                return await get_purpose_proposal_endpoint(project_id, user_id)
        except Exception as e:
            logger.error(
                f"Error generating purpose proposal for project {project_id} using GEMINI_API_KEY_{index + 1}: {e}"
            )
            logger.exception("Exception details:", exc_info=True)
            continue
    logger.error(
        f"Failed to generate purpose proposal for project {project_id} using all available GEMINI_API_KEYS."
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
    # Step 1: Verify that the user is a manager of the project
    await _require_manager(user_id, project_id)

    # Step 2: Update purpose_id of tasks
    assignments = await OrganizationService().get_proposal_assignments(
        sprint_id=False, purpose_id=True
    )

    for assignment in assignments:
        if assignment["purpose_id"] is not None:
            try:
                await TaskService().update_task_purpose_id(
                    task_id=assignment["task_id"], purpose_id=assignment["purpose_id"]
                )
            except Exception as e:
                logger.error(
                    f"Error applying purpose proposal for project {project_id}, purpose {assignment['purpose_id']}: {e}"
                )
                logger.exception("Exception details:", exc_info=True)
                raise HTTPException(
                    status_code=500,
                    detail=f"Failed to apply purpose proposal for purpose {assignment['purpose_id']}.",
                )
    # Step 3: Update purpose proposed status for purposes
    used_purpose_ids = [
        assignment["purpose_id"]
        for assignment in assignments
        if assignment["purpose_id"] is not None
    ]

    for purpose_id in used_purpose_ids:
        await OrganizationService().update_purpose_proposed_status(
            purpose_id=purpose_id, is_proposed=False
        )

    # Delete temporary purpose proposal
    await OrganizationService().delete_proposal(
        task_id=None, sprint=False, purpose=True
    )

    return ProposalApplyResult(status="persisted")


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
