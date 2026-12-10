from ..services.projects.service import ProjectService
from ..services.organization.service import OrganizationService
from ..services.feedback.service import FeedbackService
from ..schemas.project import (
    AddProjectRequest,
    AddProjectSettingsMemberRequest,
    AddProjectSettingsMembersRequest,
    ProjectMember,
    ProjectSettingsMemberResponse,
    ProjectSettingsPatch,
    ProjectSettingsResponse,
    UpdateServerIdRequest,
)
from ..schemas.task import TaskResponse, ExtractedTaskResponse
from ..schemas.assignment_feedback import AssignmentFeedbackResponse
from ..services.projects.repository import ProjectSettingsError
from ..services.messaging.service import MessagingService
from ..utils.auth_token import get_current_user_id, get_project_ai_user_id

from fastapi import APIRouter, Depends, HTTPException, Path, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from starlette.requests import Request
from starlette.responses import JSONResponse, Response as StarletteResponse
from typing import Annotated
import logging
import asyncio


class ProjectSettingsValidationRoute(APIRoute):
    """Return project-settings validation errors in the contract's error shape."""

    def get_route_handler(self):
        original_handler = super().get_route_handler()

        async def handler(request: Request) -> StarletteResponse:
            try:
                return await original_handler(request)
            except RequestValidationError as exc:
                parts = request.url.path.strip("/").split("/")
                if parts and parts[0] == "api":
                    parts = parts[1:]
                is_project_delete = len(parts) == 2 and parts[0] == "projects"
                if (
                    not is_project_delete
                    and (
                        len(parts) < 3
                        or parts[0] != "projects"
                        or parts[2] not in {"settings", "members"}
                    )
                ):
                    raise
                messages = "; ".join(
                    f"{'.'.join(str(part) for part in error['loc'][1:])}: {error['msg']}"
                    for error in exc.errors()
                )
                return JSONResponse(
                    status_code=422,
                    content={"detail": messages or "Invalid request."},
                )

        return handler


router = APIRouter(
    tags=["Project"],
    route_class=ProjectSettingsValidationRoute,
)
logger = logging.getLogger(__name__)


def get_project_service() -> ProjectService:
    return ProjectService()

def get_messaging_service() -> MessagingService:
    return MessagingService()


def get_organization_service() -> OrganizationService:
    return OrganizationService()


def get_feedback_service() -> FeedbackService:
    return FeedbackService()


ProjectSettingsPathId = Annotated[int, Path(gt=0, le=2_147_483_647)]


def execute_project_settings(operation):
    try:
        return operation()
    except ProjectSettingsError as exc:
        content = {"detail": exc.detail}
        if exc.code is not None:
            content["code"] = exc.code
        return JSONResponse(status_code=exc.status_code, content=content)
    except Exception:
        logger.exception("Project settings request failed")
        return JSONResponse(
            status_code=500,
            content={"detail": "Unable to process the project settings request."},
        )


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


@router.get(
    "/projects/{project_id}/settings",
    response_model=ProjectSettingsResponse,
)
def get_project_settings_router(
    project_id: ProjectSettingsPathId,
    user_id: Annotated[int, Depends(get_project_ai_user_id)],
    service: ProjectService = Depends(get_project_service),
):
    return execute_project_settings(lambda: service.get_settings(project_id, user_id))


@router.patch(
    "/projects/{project_id}/settings",
    response_model=ProjectSettingsResponse,
)
def patch_project_settings_router(
    project_id: ProjectSettingsPathId,
    patch: ProjectSettingsPatch,
    user_id: Annotated[int, Depends(get_project_ai_user_id)],
    service: ProjectService = Depends(get_project_service),
):
    return execute_project_settings(
        lambda: service.update_settings(
            project_id, user_id, patch.model_dump(exclude_unset=True)
        )
    )


# @router.get(
#     "{user_id}/projects/{project_id}/members",
#     response_model=list[ProjectSettingsMemberResponse],
# )
# def get_managed_project_members_router(
#     project_id: int,
#     user_id: int,
#     service: ProjectService = Depends(get_project_service),
# ):
#     return execute_project_settings(
#         lambda: service.get_project_members(project_id)
#     )


@router.get(
    "/projects/{project_id}/platform-members",
    summary="Get messaging platform members not yet assigned to a project account",
)
async def get_project_platform_members_router(
    project_id: ProjectSettingsPathId,
    user_id: Annotated[int, Depends(get_current_user_id)],
    service: ProjectService = Depends(get_project_service),
    messaging: MessagingService = Depends(get_messaging_service),
):
    settings = execute_project_settings(
        lambda: service.get_settings(project_id, user_id)
    )
    if isinstance(settings, JSONResponse):
        return settings
    try:
        platform = settings["platform"].strip().lower()
        if platform == "discord":
            return await messaging.get_members(settings["server_id"])
        if platform == "telegram":
            return await asyncio.to_thread(
                messaging.get_telegram_admins, settings["server_id"]
            )
        raise ProjectSettingsError(400, "Unsupported messaging platform.")
    except ProjectSettingsError as exc:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    except HTTPException as exc:
        return JSONResponse(
            status_code=exc.status_code, content={"detail": exc.detail}
        )
    except Exception:
        logger.exception("Could not retrieve project platform members")
        return JSONResponse(
            status_code=500,
            content={"detail": "Unable to retrieve project platform members."},
        )


@router.post(
    "/projects/{project_id}/members",
    response_model=ProjectSettingsMemberResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_managed_project_member_router(
    project_id: ProjectSettingsPathId,
    request: AddProjectSettingsMemberRequest,
    user_id: Annotated[int, Depends(get_current_user_id)],
    service: ProjectService = Depends(get_project_service),
):
    return execute_project_settings(
        lambda: service.add_managed_project_member(
            project_id,
            user_id,
            request.username,
            request.messaging_account_id,
        )
    )


@router.post(
    "/projects/{project_id}/members/batch",
    response_model=list[ProjectSettingsMemberResponse],
    status_code=status.HTTP_201_CREATED,
)
def add_managed_project_members_router(
    project_id: ProjectSettingsPathId,
    request: AddProjectSettingsMembersRequest,
    user_id: Annotated[int, Depends(get_current_user_id)],
    service: ProjectService = Depends(get_project_service),
):
    return execute_project_settings(
        lambda: service.add_managed_project_members(
            project_id,
            user_id,
            [member.model_dump() for member in request.members],
        )
    )


@router.delete(
    "/projects/{project_id}/members/{target_user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_managed_project_member_router(
    project_id: ProjectSettingsPathId,
    target_user_id: ProjectSettingsPathId,
    user_id: Annotated[int, Depends(get_current_user_id)],
    service: ProjectService = Depends(get_project_service),
):
    result = execute_project_settings(
        lambda: service.remove_managed_project_member(
            project_id, user_id, target_user_id
        )
    )
    if isinstance(result, JSONResponse):
        return result
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/projects/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_managed_project_router(
    project_id: ProjectSettingsPathId,
    user_id: Annotated[int, Depends(get_current_user_id)],
    service: ProjectService = Depends(get_project_service),
):
    result = execute_project_settings(
        lambda: service.delete_managed_project(project_id, user_id)
    )
    if isinstance(result, JSONResponse):
        return result
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/projects/update-server-id",
    summary="Update the server ID of a project when a group is migrated to a supergroup",
)
def update_project_server_id_router(
    payload: UpdateServerIdRequest,
    service: ProjectService = Depends(get_project_service),
):
    try:
        service.update_server_id(payload.old_server_id, payload.new_server_id)
        return {"success": True, "message": "Server ID updated successfully."}
    except Exception as e:
        logger.error(
            f"Error updating server ID from {payload.old_server_id} to {payload.new_server_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to update server ID.")
