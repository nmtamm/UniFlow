from ..services.auth.repository import AuthRepository
from ..services.auth.service import AuthError, AuthService
from ..services.projects.service import ProjectService
from ..services.organization.service import OrganizationService
from ..services.notifications.service import NotificationService
from ..services.feedback.service import FeedbackService
from ..schemas.project import ProjectMember, AddProjectRequest
from ..schemas.task import TaskResponse, ExtractedTaskResponse
from ..schemas.notification import NotificationResponse
from ..utils.auth_token import get_current_user_id
from ..schemas.assignment_feedback import (
    AssignmentFeedback,
    ReplyAssignmentFeedbackRequest,
)

from fastapi import APIRouter, Depends, HTTPException
import logging

router = APIRouter()
logger = logging.getLogger(__name__)


def get_project_service() -> ProjectService:
    return ProjectService()


def get_auth_service() -> AuthService:
    return AuthService(backend=AuthRepository())


def get_organization_service() -> OrganizationService:
    return OrganizationService()


def get_notification_service() -> NotificationService:
    return NotificationService()


def get_feedback_service() -> FeedbackService:
    return FeedbackService()


@router.post("/query-username", summary="Query username by search string")
def query_username_route(query: str, service: AuthService = Depends(get_auth_service)):
    try:
        return service.query_username(query)
    except AuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/add-project", summary="Add a new project")
def add_project_router(
    name: str,
    server_id: str,
    platform: str,
    request: AddProjectRequest,
    service: ProjectService = Depends(get_project_service),
):
    members = request.members

    try:
        service.add_project(name, server_id, platform, members)
        return {"success": True, "message": f"Project '{name}' added successfully."}

    except Exception as e:
        raise HTTPException(status_code=e.status_code, detail=e.detail)


@router.get("/roles", summary="Get all roles")
def get_roles_router(service: ProjectService = Depends(get_project_service)):
    try:
        roles = service.get_roles()
        return {"roles": roles}
    except Exception as e:
        logger.error(f"Error retrieving roles: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve roles.")


@router.get("/{user_id}/notifications", summary="Get notifications for a user")
def get_notifications_router(
    user_id: int, service: NotificationService = Depends(get_notification_service)
):
    try:
        result = service.get_notifications(user_id)
        if result is None:
            raise HTTPException(status_code=404, detail="User not found.")
        return {"success": True, "notifications": result}
    except Exception as e:
        logger.error(f"Error retrieving notifications for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve notifications.")


@router.get("/{user_id}/feedbacks", summary="Get assignment feedbacks for a user")
def get_feedbacks_router(
    user_id: int, service: FeedbackService = Depends(get_feedback_service)
):
    try:
        feedbacks = service.get_assignment_feedback()
        return feedbacks
    except Exception as e:
        logger.error(f"Error retrieving feedbacks for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve feedbacks.")


@router.post(
    "/{user_id}/projects/{project_id}/notifications/mark-all-read",
    summary="Mark all notifications as read for a user in a project",
)
def mark_all_notifications_read_router(
    user_id: int,
    project_id: int,
    service: NotificationService = Depends(get_notification_service),
):
    try:
        success = service.mark_all_notifications_read(user_id, project_id)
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


@router.post(
    "/{user_id}/projects/{project_id}/notifications/{notification_id}/mark-read",
    summary="Mark one notification as read",
)
def mark_notification_read_router(
    user_id: int,
    project_id: int,
    notification_id: int,
    current_user_id: int = Depends(get_current_user_id),
    service: NotificationService = Depends(get_notification_service),
):
    if user_id != current_user_id:
        raise HTTPException(
            status_code=403, detail="You can only update your own notifications."
        )
    try:
        found = service.mark_notification_read(
            current_user_id, project_id, notification_id
        )
    except Exception as exc:
        logger.exception("Failed to mark notification %s as read", notification_id)
        raise HTTPException(
            status_code=500, detail="Failed to mark notification as read."
        ) from exc
    if not found:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"success": True}


@router.get(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{assignment_feedback_id}",
    summary="Get assignment feedback by ID for a user in a project and task",
)
def get_feedback_by_id_router(
    user_id: int,
    project_id: int,
    task_id: int,
    assignment_feedback_id: int,
    service: FeedbackService = Depends(get_feedback_service),
):
    try:
        feedback = service.get_assignment_feedback_by_id(
            project_id, assignment_feedback_id
        )
        if feedback is None:
            raise HTTPException(status_code=404, detail="Feedback not found.")
        return feedback
    except Exception as e:
        logger.error(
            f"Error retrieving feedback with ID {assignment_feedback_id} for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve feedback.")
