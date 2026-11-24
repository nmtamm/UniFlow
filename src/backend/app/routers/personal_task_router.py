import json
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from ..schemas.personal_tasks import (
    PersonalResourceCreate,
    PersonalTaskCreate,
    PersonalTaskResource,
    PersonalTaskResponse,
    PersonalTaskUpdate,
)
from ..services.personal_task_repository import PersonalTaskRepository
from ..services.personal_task_services import PersonalTaskError, PersonalTaskService


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Personal Task Creation"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
QueryId = Annotated[int, Query(gt=0, le=2147483647)]


def get_personal_task_service() -> PersonalTaskService:
    """Wire PersonalTaskRepository into PersonalTaskService."""
    return PersonalTaskService(backend=PersonalTaskRepository())


Service = Annotated[PersonalTaskService, Depends(get_personal_task_service)]


def execute(operation):
    try:
        return operation()
    except PersonalTaskError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc
    except Exception as exc:
        logger.exception("Personal task request failed")
        raise HTTPException(500, "Unable to process personal task request.") from exc


ERRORS = {
    400: {"description": "Invalid personal task payload, deadline, or relationship ID"},
    401: {"description": "Authentication required"},
    403: {"description": "Personal tasks can only be accessed or modified by their owner"},
    404: {"description": "Project, personal task, or resource not found"},
    502: {"description": "Invalid personal task integration result"},
    503: {"description": "Personal task repository is not implemented or unavailable"},
}


@router.post(
    "/projects/{project_id}/personal-tasks",
    response_model=PersonalTaskResponse,
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
)
async def create_personal_task(project_id: PathId, http_request: Request, service: Service):
    """Create a personal task (personal=1, status='to-do') or official task (personal=0, status='pending-accept') with optional web links & binary files."""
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
        personal_val = True if raw_personal is None else str(raw_personal).lower() in ("true", "1", "yes")
        payload = {
            "title": form.get("title"),
            "description": form.get("description") or None,
            "due_date": form.get("due_date"),
            "user_id": _opt_int("user_id"),
            "personal": personal_val,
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
        parsed = PersonalTaskCreate.model_validate(payload)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc

    return execute(lambda: service.create(project_id, parsed, files=files))


@router.get(
    "/projects/{project_id}/personal-tasks",
    response_model=list[PersonalTaskResponse],
    responses=ERRORS,
)
def list_personal_tasks(
    project_id: PathId,
    user_id: QueryId,
    service: Service,
):
    """List personal tasks owned by user_id within project_id."""
    return execute(lambda: service.list_by_user(project_id, user_id))


@router.patch(
    "/personal-tasks/{task_id}",
    response_model=PersonalTaskResponse,
    responses=ERRORS,
)
def update_personal_task(task_id: PathId, request: PersonalTaskUpdate, service: Service):
    """Update a personal task's metadata or status."""
    return execute(lambda: service.update(task_id, request))


@router.delete(
    "/personal-tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=ERRORS,
)
def delete_personal_task(
    task_id: PathId,
    user_id: QueryId,
    service: Service,
):
    """Delete a personal task owned by user_id."""
    execute(lambda: service.delete(task_id, user_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/personal-tasks/{task_id}/resources",
    response_model=PersonalTaskResource,
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
)
def add_personal_task_resource(
    task_id: PathId, request: PersonalResourceCreate, service: Service
):
    """Attach a resource link to a personal task."""
    return execute(lambda: service.add_resource(task_id, request))


@router.delete(
    "/personal-tasks/{task_id}/resources/{resource_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=ERRORS,
)
def remove_personal_task_resource(
    task_id: PathId,
    resource_id: PathId,
    user_id: QueryId,
    service: Service,
):
    """Remove a resource link belonging to a personal task."""
    execute(lambda: service.remove_resource(task_id, resource_id, user_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
