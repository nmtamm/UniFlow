from ..services.database_services import (
    query_username,
    add_project,
    get_roles,
    get_projects,
    get_role,
    get_project_members,
    edit_extracted_task,
    get_project_sprints,
    get_project_purposes,
    create_assignment_feedback,
)
from ..database.schema import AddProjectRequest
from ..schemas.task import TaskResponse, ExtractedTaskResponse
from ..schemas.assignment_feedback import AssignmentFeedbackResponse

from fastapi import APIRouter, HTTPException
import logging

router = APIRouter(tags=["Project"])
logger = logging.getLogger(__name__)


@router.get("/{user_id}/projects")
def get_projects_router(user_id: int):
    try:
        projects = get_projects(user_id)
        return projects
    except Exception as e:
        logger.error(f"Error retrieving projects: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve projects.")


@router.get("/{user_id}/projects/{project_id}/roles")
def get_project_role(user_id: int, project_id: int):
    try:
        role = get_role(user_id, project_id)
        return role
    except Exception as e:
        logger.error(
            f"Error retrieving role for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve role.")


@router.get("/{user_id}/projects/{project_id}/member-ids")
def get_project_member_ids(project_id: int):
    try:
        members = get_project_members(project_id)
        member_ids = [member["user_id"] for member in members]
        return member_ids
    except Exception as e:
        logger.error(f"Error retrieving members for project {project_id}: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to retrieve project members."
        )


@router.get("/{user_id}/projects/{project_id}/members")
def get_project_members_router(project_id: int):
    try:
        members = get_project_members(project_id)
        return members
    except Exception as e:
        logger.error(f"Error retrieving members for project {project_id}: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to retrieve project members."
        )


@router.get("/{user_id}/projects/{project_id}/sprints")
def get_project_sprints_router(user_id: int, project_id: int):
    try:
        sprints = get_project_sprints(project_id)
        return sprints
    except Exception as e:
        logger.error(
            f"Error retrieving sprints for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve sprints.")


@router.get("/{user_id}/projects/{project_id}/sprint-ids")
def get_project_sprint_ids_router(user_id: int, project_id: int):
    try:
        sprints = get_project_sprints(project_id)
        sprint_ids = [sprint.id for sprint in sprints]
        return sprint_ids
    except Exception as e:
        logger.error(
            f"Error retrieving sprint IDs for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve sprint IDs.")


@router.get("/{user_id}/projects/{project_id}/purposes")
def get_project_purposes_router(user_id: int, project_id: int):
    try:
        purposes = get_project_purposes(project_id)
        return purposes
    except Exception as e:
        logger.error(
            f"Error retrieving purposes for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purposes.")


@router.get("/{user_id}/projects/{project_id}/purpose-ids")
def get_project_purpose_ids_router(user_id: int, project_id: int):
    try:
        purposes = get_project_purposes(project_id)
        purpose_ids = [purpose.id for purpose in purposes]
        return purpose_ids
    except Exception as e:
        logger.error(
            f"Error retrieving purpose IDs for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve purpose IDs.")


@router.post("/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks")
def create_assignment_feedback_router(
    user_id: int, project_id: int, task_id: int, feedback: AssignmentFeedbackResponse
):
    try:
        create_assignment_feedback(feedback)
    except Exception as e:
        logger.error(
            f"Error creating assignment feedback for user {user_id} in project {project_id}, task {task_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to create assignment feedback."
        )
