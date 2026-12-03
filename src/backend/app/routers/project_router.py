from ..services.projects.service import ProjectService
from ..services.organization.service import OrganizationService
from ..services.feedback.service import FeedbackService
from ..schemas.project import ProjectMember, AddProjectRequest
from ..schemas.task import TaskResponse, ExtractedTaskResponse
from ..schemas.assignment_feedback import AssignmentFeedbackResponse

from fastapi import APIRouter, Depends, HTTPException
import logging

router = APIRouter(tags=["Project"])
logger = logging.getLogger(__name__)


def get_project_service() -> ProjectService:
    return ProjectService()


def get_organization_service() -> OrganizationService:
    return OrganizationService()


def get_feedback_service() -> FeedbackService:
    return FeedbackService()


@router.get("/{user_id}/projects", summary="Get projects for a user")
def get_projects_router(
    user_id: int, service: ProjectService = Depends(get_project_service)
):
    try:
        projects = service.get_projects(user_id)
        return projects
    except Exception as e:
        logger.error(f"Error retrieving projects: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve projects.")


@router.get(
    "/{user_id}/projects/{project_id}/role", summary="Get role of a user in a project"
)
def get_project_role(
    user_id: int,
    project_id: int,
    service: ProjectService = Depends(get_project_service),
):
    try:
        role = service.get_role(user_id, project_id)
        return role
    except Exception as e:
        logger.error(
            f"Error retrieving role for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve role.")


@router.get(
    "/{user_id}/projects/{project_id}/member-ids", summary="Get member IDs of a project"
)
def get_project_member_ids(
    project_id: int, service: ProjectService = Depends(get_project_service)
):
    try:
        return service.get_project_member_ids(project_id)
    except Exception as e:
        logger.error(f"Error retrieving members for project {project_id}: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to retrieve project members."
        )


@router.get(
    "/{user_id}/projects/{project_id}/members", summary="Get members of a project"
)
def get_project_members_router(
    project_id: int, service: ProjectService = Depends(get_project_service)
):
    try:
        members = service.get_project_members(project_id)
        return members
    except Exception as e:
        logger.error(f"Error retrieving members for project {project_id}: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to retrieve project members."
        )


@router.get(
    "/{user_id}/projects/{project_id}/sprints", summary="Get sprints of a project"
)
def get_project_sprints_router(
    user_id: int,
    project_id: int,
    service: OrganizationService = Depends(get_organization_service),
):
    try:
        sprints = service.get_project_sprints(project_id)
        return sprints
    except Exception as e:
        logger.error(
            f"Error retrieving sprints for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve sprints.")


@router.get(
    "/{user_id}/projects/{project_id}/sprint-ids", summary="Get sprint IDs of a project"
)
def get_project_sprint_ids_router(
    user_id: int,
    project_id: int,
    service: OrganizationService = Depends(get_organization_service),
):
    try:
        sprints = service.get_project_sprints(project_id)
        sprint_ids = [sprint.id for sprint in sprints]
        return sprint_ids
    except Exception as e:
        logger.error(
            f"Error retrieving sprint IDs for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve sprint IDs.")


@router.get(
    "/{user_id}/projects/{project_id}/purposes", summary="Get purposes of a project"
)
def get_project_purposes_router(
    user_id: int,
    project_id: int,
    service: OrganizationService = Depends(get_organization_service),
):
    try:
        purposes = service.get_project_purposes(project_id)
        return purposes
    except Exception as e:
        logger.error(
            f"Error retrieving purposes for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purposes.")


@router.get(
    "/{user_id}/projects/{project_id}/purpose-ids",
    summary="Get purpose IDs of a project",
)
def get_project_purpose_ids_router(
    user_id: int,
    project_id: int,
    service: OrganizationService = Depends(get_organization_service),
):
    try:
        purposes = service.get_project_purposes(project_id)
        purpose_ids = [purpose.id for purpose in purposes]
        return purpose_ids
    except Exception as e:
        logger.error(
            f"Error retrieving purpose IDs for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purpose IDs.")


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks",
    summary="Create assignment feedback for a task",
)
def create_assignment_feedback_router(
    user_id: int,
    project_id: int,
    task_id: int,
    feedback: AssignmentFeedbackResponse,
    service: FeedbackService = Depends(get_feedback_service),
):
    try:
        success = service.create_assignment_feedback(feedback)
        if not success:
            raise HTTPException(
                status_code=400,
                detail=f"Failed to create assignment feedback for task {task_id}.",
            )
        return {"success": True, "message": "Assignment feedback created successfully."}
    except Exception as e:
        logger.error(
            f"Error creating assignment feedback for user {user_id} in project {project_id}, task {task_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to create assignment feedback."
        )

@router.get(
    "/{user_id}/projects/check-existence",
    summary="Check if a project already exist or not",)
def check_project_existence_router(
    user_id: int,
    server_id: str,
    service: ProjectService = Depends(get_project_service),
):
    try:
        exists = service.check_project_existence(server_id)
        return {"exists": exists}
    except Exception as e:
        logger.error(
            f"Error checking project existence for user {user_id} and server {server_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to check project existence."
        )