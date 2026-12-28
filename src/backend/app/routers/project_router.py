import logging
import asyncio

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from starlette.requests import Request
from starlette.responses import JSONResponse, Response as StarletteResponse
from typing import Annotated

# Import all necessary schemas
from ..schemas.project import (
    AddProjectRequest,
    InvitationDecision,
    AddProjectSettingsMemberRequest,
    AddProjectSettingsMembersRequest,
    ProjectSettingsMemberResponse,
    ProjectSettingsPatch,
    ProjectSettingsResponse,
    UpdateServerIdRequest,
)

# Import all necessary services
from ..services.ai.activity import active_requests
from ..services.projects.service import ProjectService
from ..services.messaging.service import MessagingService

# Import all necessary utilities
from ..utils.auth_token import get_current_user_id, get_verified_user_id

# Import all necessary error classes
from ..error.project import ProjectSettingsError, ProjectError


class ProjectSettingsValidationRoute(APIRoute):
    """Return project-settings validation errors in the contract's error shape."""

    def get_route_handler(self):
        original_handler = super().get_route_handler()

        async def handler(request: Request) -> StarletteResponse:
            try:
                return await original_handler(request)
            except (ProjectError, ProjectSettingsError) as exc:
                body = {"detail": exc.detail}
                if isinstance(exc, ProjectSettingsError) and exc.code:
                    body["code"] = exc.code
                return JSONResponse(status_code=exc.status_code, content=body)
            except RequestValidationError as exc:
                parts = request.url.path.strip("/").split("/")
                if parts and parts[0] == "api":
                    parts = parts[1:]
                is_project_delete = len(parts) == 2 and parts[0] == "projects"
                if not is_project_delete and (
                    len(parts) < 3
                    or parts[0] != "projects"
                    or parts[2] not in {"settings", "members"}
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


@router.get("/ai/activity", summary="List my in-flight manual AI requests")
async def ai_activity(response: Response, user_id: Annotated[int, Depends(get_current_user_id)]):
    response.headers["Cache-Control"] = "no-store"
    return active_requests(user_id)


def get_project_service() -> ProjectService:
    return ProjectService()


def require_project_user(
    user_id: int, caller: Annotated[int, Depends(get_verified_user_id)]
):
    if user_id != caller:
        raise HTTPException(403, "User mismatch.")


ProjectDependency = Annotated[ProjectService, Depends(get_project_service)]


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
async def get_projects_router(user_id: int):
    try:
        projects = await ProjectService().get_projects(user_id)
        return projects
    except Exception as e:
        logger.error(f"Error retrieving projects: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve projects.")


@router.get(
    "/{user_id}/projects/{project_id}/role", summary="Get role of a user in a project"
)
async def get_project_role(
    user_id: int,
    project_id: int,
):
    try:
        role = await ProjectService().get_role(user_id, project_id)
        return role
    except Exception as e:
        logger.error(
            f"Error retrieving role for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve role.")


@router.get(
    "/{user_id}/projects/{project_id}/member-ids", summary="Get member IDs of a project"
)
async def get_project_member_ids(project_id: int):
    try:
        return await ProjectService().get_project_member_ids(project_id)
    except Exception as e:
        logger.error(f"Error retrieving members for project {project_id}: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to retrieve project members."
        )


@router.get(
    "/{user_id}/projects/{project_id}/members", summary="Get members of a project"
)
async def get_project_members_router(project_id: int):
    try:
        members = await ProjectService().get_project_members(project_id)
        return members
    except Exception as e:
        logger.error(f"Error retrieving members for project {project_id}: {e}")
        raise HTTPException(
            status_code=500, detail="Failed to retrieve project members."
        )


@router.get(
    "/{user_id}/projects/check-existence",
    summary="Check if a project already exist or not",
)
async def check_project_existence_router(
    user_id: int,
    server_id: str,
):
    try:
        exists = await ProjectService().check_project_existence(server_id)
        return {"exists": exists}
    except Exception as e:
        logger.error(
            f"Error checking project existence for user {user_id} and server {server_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to check project existence."
        )


@router.get(
    "/{user_id}/projects/{project_id}/settings",
    dependencies=[Depends(require_project_user)],
    response_model=ProjectSettingsResponse,
    summary="Get settings of a project for a user",
)
async def get_project_settings_router(
    project_id: int,
    user_id: int,
):
    try:
        return await ProjectService().get_settings(project_id, user_id)
    except ProjectSettingsError as exc:
        content = {"detail": exc.detail}
        if exc.code is not None:
            content["code"] = exc.code
        return JSONResponse(status_code=exc.status_code, content=content)


@router.patch(
    "/{user_id}/projects/{project_id}/settings",
    response_model=ProjectSettingsResponse,
    summary="Update settings of a project for a user",
)
async def patch_project_settings_router(
    project_id: int,
    patch: ProjectSettingsPatch,
    user_id: int,
    authenticated_user_id: Annotated[int, Depends(get_current_user_id)],
):
    if authenticated_user_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Authenticated user does not match path user_id.",
        )
    try:
        return await ProjectService().update_settings(
            project_id, user_id, patch.model_dump(exclude_unset=True)
        )
    except ProjectSettingsError as exc:
        content = {"detail": exc.detail}
        if exc.code is not None:
            content["code"] = exc.code
        return JSONResponse(status_code=exc.status_code, content=content)


@router.get(
    "/{user_id}/projects/{project_id}/platform-members",
    dependencies=[Depends(require_project_user)],
    summary="Get messaging platform members not yet assigned to a project account",
)
async def get_project_platform_members_router(
    project_id: int,
    user_id: int,
):
    settings = await ProjectService().get_settings(project_id, user_id)
    if isinstance(settings, JSONResponse):
        return settings
    try:
        platform = settings["platform"].strip().lower()
        if platform == "discord":
            return await MessagingService().get_members(settings["server_id"])
        if platform == "telegram":
            return await asyncio.to_thread(
                MessagingService().get_telegram_admins, settings["server_id"]
            )
        raise ProjectSettingsError(400, "Unsupported messaging platform.")
    except ProjectSettingsError as exc:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    except HTTPException as exc:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    except Exception:
        logger.exception("Could not retrieve project platform members")
        return JSONResponse(
            status_code=500,
            content={"detail": "Unable to retrieve project platform members."},
        )


@router.post(
    "/{user_id}/projects/{project_id}/members",
    dependencies=[Depends(require_project_user)],
    response_model=list[ProjectSettingsMemberResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Invite members to a project",
)
async def add_managed_project_members_router(
    project_id: int,
    request: AddProjectSettingsMembersRequest,
    user_id: int,
    service: ProjectDependency,
):
    return await service.add_managed_project_members(
        project_id,
        user_id,
        [member.model_dump() for member in request.members],
    )


@router.get(
    "/{user_id}/projects/{project_id}/invitations",
    dependencies=[Depends(require_project_user)],
    response_model=list[ProjectSettingsMemberResponse],
)
async def list_pending_invitations(
    user_id: int, project_id: int, service: ProjectDependency
):
    return await service.list_pending_invitations(project_id, user_id)


@router.post(
    "/{user_id}/projects/{project_id}/invitations/respond",
    dependencies=[Depends(require_project_user)],
)
async def respond_to_invitation(
    user_id: int,
    project_id: int,
    request: InvitationDecision,
    service: ProjectDependency,
):
    result = await service.respond_to_invitation(user_id, project_id, request.decision)
    return {"status": result}


@router.delete(
    "/{user_id}/projects/{project_id}/members/{target_user_id}",
    dependencies=[Depends(require_project_user)],
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a member from a project",
)
async def remove_managed_project_member_router(
    project_id: int,
    target_user_id: int,
    user_id: int,
):
    result = await ProjectService().remove_managed_project_member(
        project_id, user_id, target_user_id
    )
    if isinstance(result, JSONResponse):
        return result
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{user_id}/projects/{project_id}",
    dependencies=[Depends(require_project_user)],
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a managed project",
)
async def delete_managed_project_router(
    project_id: int,
    user_id: int,
):
    result = await ProjectService().delete_managed_project(project_id, user_id)
    if isinstance(result, JSONResponse):
        return result
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/projects/update-server-id",
    summary="Update the server ID of a project when a group is migrated to a supergroup",
)
async def update_project_server_id_router(
    payload: UpdateServerIdRequest,
):
    try:
        await ProjectService().update_server_id(
            payload.old_server_id, payload.new_server_id
        )
        return {"success": True, "message": "Server ID updated successfully."}
    except Exception as e:
        logger.error(
            f"Error updating server ID from {payload.old_server_id} to {payload.new_server_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to update server ID.")


@router.post(
    "/{user_id}/projects",
    dependencies=[Depends(require_project_user)],
    summary="Add a new project",
)
async def add_project_router(
    user_id: int,
    name: str,
    server_id: str,
    platform: str,
    request: AddProjectRequest,
    service: ProjectDependency,
):
    await service.add_project(name, server_id, platform, request.members, user_id)
    return {"success": True, "message": f"Project '{name}' added successfully."}


@router.get("/roles", summary="Get all roles")
async def get_roles_router():
    try:
        roles = await ProjectService().get_roles()
        return {"roles": roles}
    except Exception as e:
        logger.error(f"Error retrieving roles: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve roles.")
