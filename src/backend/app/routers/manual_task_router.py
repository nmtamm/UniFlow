import json
import logging
from typing import Annotated, Union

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
from starlette.datastructures import UploadFile as FormFile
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


async def read_resource_create(
    request: Request,
) -> tuple[ResourceCreate | None, list[FormFile]]:
    """A pasted link from a JSON body, or files from a multipart form.

    One route, because both do the same thing to the same list, and because a file cannot
    arrive as a link: its stored value is an object key only the server can mint. A JSON
    body still means a link, so nothing that spoke to this route before has to change.
    """
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        files = [item for item in form.getlist("files") if isinstance(item, FormFile)]
        if not files:
            raise RequestValidationError(
                [
                    {
                        "loc": ("body", "files"),
                        "msg": "Attach at least one file.",
                        "type": "value_error.missing",
                    }
                ]
            )
        return None, files

    try:
        return ResourceCreate.model_validate_json(await request.body()), []
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc


# The body is read by hand, so it is described by hand too: without this the route would
# show up in /docs and in the generated client with no body at all.
ADD_RESOURCE_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            "application/json": {"schema": ResourceCreate.model_json_schema()},
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "properties": {
                        "files": {
                            "type": "array",
                            "items": {"type": "string", "format": "binary"},
                            "description": "Files to upload and attach to the task.",
                        },
                    },
                    "required": ["files"],
                }
            },
        },
    }
}


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources",
    response_model=Union[TaskResource, list[TaskResource]],
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
    openapi_extra=ADD_RESOURCE_BODY,
)
async def add_task_resource(
    task_id: PathId,
    user_id: PathId,
    request: Request,
    service: Service,
    actor_user_id: CurrentUserId,
    project_id: PathId,
):
    """Attach a resource link, or upload files and attach each one."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    link, files = await read_resource_create(request)
    if files:
        return execute(
            lambda: service.add_resource_files(task_id, files, user_id, project_id)
        )
    return execute(lambda: service.add_resource(task_id, link, user_id, project_id))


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
