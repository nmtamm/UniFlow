import json
import logging
from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
    status,
    UploadFile,
    Form,
    File,
)
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from ..schemas.manual_tasks import (
    ManualTaskCreate,
    ManualTaskResponse,
    ManualTaskUpdate,
    ResourceCreate,
    TaskResource,
)
from ..schemas.task import TaskResponse
from ..services.tasks.repository import ManualTaskError
from ..services.tasks.service import ManualTaskService
from ..utils.auth_token import get_current_user_id

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Manual Task Assignment"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
QueryId = Annotated[int, Query(gt=0, le=2147483647)]
CurrentUserId = Annotated[int, Depends(get_current_user_id)]


def get_manual_task_service() -> ManualTaskService:
    """Construct the service with its default repository backend."""
    return ManualTaskService()


Service = Annotated[ManualTaskService, Depends(get_manual_task_service)]


def execute(operation):
    try:
        return operation()
    except ManualTaskError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc
    except Exception as exc:
        logger.exception("Manual task assignment request failed")
        raise HTTPException(500, "Unable to process manual task assignment.") from exc


ERRORS = {
    400: {"description": "Invalid assignment, deadline, or related project entity"},
    401: {"description": "Authentication required"},
    403: {"description": "Insufficient task or resource permissions"},
    404: {"description": "Project, task, or resource not found"},
    409: {"description": "Conflicting task update"},
    502: {"description": "Invalid assignment integration result"},
    503: {"description": "Assignment integration is not connected or unavailable"},
}


@router.post(
    "/{user_id}/projects/{project_id}/tasks",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
)
async def create_manual_task(
    project_id: PathId,
    user_id: PathId,
    service: Service,
    task: Annotated[str, Form()],
    files: Annotated[list[UploadFile] | None, File()] = None,
):
    try:
        task_data = TaskResponse.model_validate_json(task)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc

    return execute(
        lambda: service.create(
            project_id,
            task_data,
            files=files or [],
            actor_user_id=user_id,
        )
    )


@router.patch(
    "/{user_id}/projects/{project_id}/tasks/{task_id}",
    response_model=TaskResponse,
    responses=ERRORS,
)
def update_task_metadata(
    task_id: PathId,
    user_id: PathId,
    request: ManualTaskUpdate,
    service: Service,
    actor_user_id: CurrentUserId,
    project_id: PathId,
):
    """Update an owner's personal task or a Manager's editable project task."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    return execute(lambda: service.update(task_id, request, user_id, project_id))


@router.get(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources",
    response_model=list[TaskResource],
    responses=ERRORS,
)
def list_task_resources(
    task_id: PathId,
    user_id: PathId,
    service: Service,
    actor_user_id: CurrentUserId,
    project_id: PathId,
):
    """List a task's resource links, each with the id required to remove it."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    return execute(lambda: service.list_resources(task_id, user_id, project_id))


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources",
    response_model=TaskResource,
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
)
def add_task_resource(
    task_id: PathId,
    user_id: PathId,
    request: ResourceCreate,
    service: Service,
    actor_user_id: CurrentUserId,
    project_id: PathId,
):
    """Attach a shared resource link; file upload/storage is a separate integration."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    return execute(lambda: service.add_resource(task_id, request, user_id, project_id))


@router.delete(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources/{resource_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=ERRORS,
)
def remove_task_resource(
    task_id: PathId,
    resource_id: PathId,
    user_id: PathId,
    service: Service,
    actor_user_id: CurrentUserId,
    project_id: PathId,
):
    """Remove a task's resource association without deleting an underlying file."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    execute(lambda: service.remove_resource(task_id, resource_id, user_id, project_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{user_id}/projects/{project_id}/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=ERRORS,
)
def delete_pending_task(
    user_id: PathId,
    project_id: PathId,
    task_id: PathId,
    service: Service,
    actor_user_id: CurrentUserId,
):
    """Delete an owner's personal task or a Manager's pending project task."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    execute(lambda: service.delete_task(user_id, project_id, task_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
