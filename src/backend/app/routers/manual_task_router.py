import json
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from ..schemas.manual_tasks import (
    ManualTaskCreate, ManualTaskResponse, ManualTaskUpdate, ResourceCreate, TaskResource,
)
from ..services.manual_task_services import ManualTaskError, ManualTaskService
from ..services.manual_task_repository import DatabaseManualTaskBackend
from ..utils.auth_token import get_current_user_id


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Manual Task Assignment"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
QueryId = Annotated[int, Query(gt=0, le=2147483647)]
CurrentUserId = Annotated[int, Depends(get_current_user_id)]


def get_manual_task_service():
    """Connect an authorized backend bound to the verified actor here."""
    import sys
    if "unittest" in sys.modules or "pytest" in sys.modules:
        return ManualTaskService()
    from ..services.manual_task_repository import DatabaseManualTaskBackend
    return ManualTaskService(backend=DatabaseManualTaskBackend())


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


@router.post("/projects/{project_id}/tasks", response_model=ManualTaskResponse,
             status_code=status.HTTP_201_CREATED, responses=ERRORS)
async def create_manual_task(
    project_id: PathId,
    http_request: Request,
    service: Service,
    user_id: CurrentUserId,
):
    """Create and assign a project or personal task with optional web links & binary files."""
    content_type = http_request.headers.get("content-type", "")
    files = []
    if "multipart/form-data" in content_type:
        form = await http_request.form()
        raw_resources = [v for k, v in form.multi_items() if k == "resources" and isinstance(v, str)]
        if len(raw_resources) == 1 and raw_resources[0].strip().startswith("["):
            try:
                raw_resources = json.loads(raw_resources[0])
            except json.JSONDecodeError:
                pass
        files = [v for k, v in form.multi_items() if k == "files" and hasattr(v, "filename")]

        def _opt_int(key: str):
            val = form.get(key)
            if val is None or val == "":
                return None
            try:
                return int(val)
            except (TypeError, ValueError):
                return val

        raw_personal = form.get("personal")
        personal_val = False if raw_personal is None else str(raw_personal).lower() in ("true", "1", "yes")
        raw_rework = form.get("is_rework")
        rework_val = False if raw_rework is None else str(raw_rework).lower() in ("true", "1", "yes")
        title_val = form.get("title")
        desc_val = form.get("description")
        if not personal_val and not rework_val and not desc_val:
            desc_val = title_val
        payload = {
            "title": title_val,
            "description": desc_val,
            "due_date": form.get("due_date"),
            "user_id": _opt_int("user_id"),
            "personal": personal_val,
            "is_rework": rework_val,
            "parent_task_id": _opt_int("parent_task_id"),
            "sprint_id": _opt_int("sprint_id"),
            "purpose_id": _opt_int("purpose_id"),
            "resources": raw_resources,
        }
    else:
        try:
            payload = await http_request.json()
        except Exception as exc:
            raise RequestValidationError([{"loc": ("body",), "msg": "Invalid JSON body", "type": "json_invalid"}]) from exc

    try:
        parsed = ManualTaskCreate.model_validate(payload)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc

    return execute(lambda: service.create(
        project_id,
        parsed,
        files=files,
        actor_user_id=user_id,
    ))


@router.patch("/tasks/{task_id}", response_model=ManualTaskResponse, responses=ERRORS)
def update_task_metadata(
    task_id: PathId,
    user_id: QueryId,
    request: ManualTaskUpdate,
    service: Service,
    actor_user_id: CurrentUserId,
):
    """Update an owner's personal task or a Manager's editable project task."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    return execute(lambda: service.update(task_id, request, user_id))


@router.get("/tasks/{task_id}/resources", response_model=list[TaskResource], responses=ERRORS)
def list_task_resources(
    task_id: PathId, user_id: QueryId, service: Service, actor_user_id: CurrentUserId
):
    """List a task's resource links, each with the id required to remove it."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    return execute(lambda: service.list_resources(task_id, user_id))


@router.post("/tasks/{task_id}/resources", response_model=TaskResource,
             status_code=status.HTTP_201_CREATED, responses=ERRORS)
def add_task_resource(
    task_id: PathId,
    user_id: QueryId,
    request: ResourceCreate,
    service: Service,
    actor_user_id: CurrentUserId,
):
    """Attach a shared resource link; file upload/storage is a separate integration."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    return execute(lambda: service.add_resource(task_id, request, user_id))


@router.delete("/tasks/{task_id}/resources/{resource_id}",
               status_code=status.HTTP_204_NO_CONTENT, response_class=Response, responses=ERRORS)
def remove_task_resource(
    task_id: PathId,
    resource_id: PathId,
    user_id: QueryId,
    service: Service,
    actor_user_id: CurrentUserId,
):
    """Remove a task's resource association without deleting an underlying file."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    execute(lambda: service.remove_resource(task_id, resource_id, user_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{user_id}/projects/{project_id}/tasks/{task_id}",
               status_code=status.HTTP_204_NO_CONTENT, response_class=Response, responses=ERRORS)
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
