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
    get_notifications,
    get_assignment_feedback,
    mark_all_notifications_read,
    reply_to_assignment_feedback,
)
from ..schemas.project import ProjectMember, AddProjectRequest
from ..schemas.task import TaskResponse, ExtractedTaskResponse
from ..schemas.notification import NotificationResponse
from ..schemas.assignment_feedback import (
    AssignmentFeedback,
    ReplyAssignmentFeedbackRequest,
)

from fastapi import APIRouter, HTTPException
import logging

router = APIRouter()
logger = logging.getLogger(__name__)


@router.post("/query-username", summary="Query username by search string")
def query_username_route(query: str):
    return query_username(query)


@router.post("/add-project", summary="Add a new project")
def add_project_router(
    name: str,
    server_id: str,
    platform: str,
    request: AddProjectRequest,
):
    members = request.members

    try:
        success = add_project(name, server_id, platform, members)
        if not success:
            raise HTTPException(
                status_code=400, detail=f"Failed to add project '{name}'."
            )
        return {"success": True, "message": f"Project '{name}' added successfully."}

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    except Exception as e:
        raise HTTPException(status_code=500, detail="Failed to create project.")


@router.get("/roles", summary="Get all roles")
def get_roles_router():
    try:
        roles = get_roles()
        return {"roles": roles}
    except Exception as e:
        logger.error(f"Error retrieving roles: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve roles.")


@router.get("/{user_id}/notifications", summary="Get notifications for a user")
def get_notifications_router(user_id: int):
    try:
        result = get_notifications(user_id)
        if result is None:
            raise HTTPException(status_code=404, detail="User not found.")
        logger.info(f"Retrieved notifications for user {user_id}: {result}")
        return {"success": True, "notifications": result}
    except Exception as e:
        logger.error(f"Error retrieving notifications for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve notifications.")


@router.get("/{user_id}/feedbacks", summary="Get assignment feedbacks for a user")
def get_feedbacks_router(user_id: int):
    try:
        feedbacks = get_assignment_feedback()
        return feedbacks
    except Exception as e:
        logger.error(f"Error retrieving feedbacks for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve feedbacks.")


@router.post(
    "/{user_id}/projects/{project_id}/notifications/mark-all-read",
    summary="Mark all notifications as read for a user in a project",
)
def mark_all_notifications_read_router(user_id: int, project_id: int):
    try:
        success = mark_all_notifications_read(user_id, project_id)
        if not success:
            raise HTTPException(
                status_code=404,
                detail=f"No notifications found for user {user_id} in project {project_id}.",
            )
        return {"success": True, "message": "All notifications marked as read."}
    except Exception as e:
        logger.error(
            f"Error marking all notifications as read for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to mark all notifications as read."
        )


@router.get(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{assignment_feedback_id}",
    summary="Get assignment feedback by ID for a user in a project and task",
)
def get_feedback_by_id_router(
    user_id: int, project_id: int, task_id: int, assignment_feedback_id: int
):
    try:
        feedbacks = get_assignment_feedback()
        feedback = next(
            (
                f
                for f in feedbacks
                if f.id == assignment_feedback_id and f.project_id == project_id
            ),
            None,
        )
        if feedback is None:
            raise HTTPException(status_code=404, detail="Feedback not found.")
        return feedback
    except Exception as e:
        logger.error(
            f"Error retrieving feedback with ID {assignment_feedback_id} for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve feedback.")
