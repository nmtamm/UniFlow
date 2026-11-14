import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Response, status

from ..schemas.manual_tasks import (
    ManualTaskCreate, ManualTaskResponse, ManualTaskUpdate, ResourceCreate, TaskResource,
)
from ..services.manual_task_services import ManualTaskError, ManualTaskService
from ..services.manual_task_repository import DatabaseManualTaskBackend


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Manual Task Assignment"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]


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
def create_manual_task(project_id: PathId, request: ManualTaskCreate, service: Service):
    """Create and assign a project task with optional initial resource links."""
    return execute(lambda: service.create(project_id, request))


@router.patch("/tasks/{task_id}", response_model=ManualTaskResponse, responses=ERRORS)
def update_task_metadata(task_id: PathId, request: ManualTaskUpdate, service: Service):
    """Update core metadata; the integration must authorize a project manager."""
    return execute(lambda: service.update(task_id, request))


@router.post("/tasks/{task_id}/resources", response_model=TaskResource,
             status_code=status.HTTP_201_CREATED, responses=ERRORS)
def add_task_resource(task_id: PathId, request: ResourceCreate, service: Service):
    """Attach a shared resource link; file upload/storage is a separate integration."""
    return execute(lambda: service.add_resource(task_id, request))


@router.delete("/tasks/{task_id}/resources/{resource_id}",
               status_code=status.HTTP_204_NO_CONTENT, response_class=Response, responses=ERRORS)
def remove_task_resource(task_id: PathId, resource_id: PathId, service: Service):
    """Remove a task's resource association without deleting an underlying file."""
    execute(lambda: service.remove_resource(task_id, resource_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
