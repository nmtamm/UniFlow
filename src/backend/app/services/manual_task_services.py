"""HTTP boundary for a separately implemented authorized assignment backend."""

from typing import Optional, Protocol, Union

from pydantic import ValidationError

from ..schemas.manual_tasks import (
    ManualTaskCreate, ManualTaskResponse, ManualTaskUpdate, ResourceCreate, TaskResource,
)


class ManualTaskError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ManualTaskBackend(Protocol):
    """Bind trusted actor context when constructing the backend.

    Create/update require the project's manager role. Resource changes allow the
    assigned member or project manager. Check project ownership of all related
    IDs. Persist a task and initial resources atomically, and handle assignment
    notifications in the persistence/notification integration.
    """

    def create(self, project_id: int, request: ManualTaskCreate) -> Union[ManualTaskResponse, dict]:
        """Create a task with server assigned_time, status pending-accept (to-do when personal)."""
        ...

    def update(self, task_id: int, request: ManualTaskUpdate) -> Union[ManualTaskResponse, dict]:
        """Apply only request.model_dump(exclude_unset=True); preserve omitted fields."""
        ...

    def add_resource(self, task_id: int, request: ResourceCreate) -> Union[TaskResource, dict]:
        ...

    def remove_resource(self, task_id: int, resource_id: int) -> None:
        """Check that resource_id belongs to task_id before removing the link."""
        ...


class ManualTaskService:
    def __init__(self, backend: Optional[ManualTaskBackend] = None):
        self.backend = backend

    def connected_backend(self):
        if self.backend is None:
            raise ManualTaskError(503, "Manual task assignment service is not connected.")
        return self.backend

    @staticmethod
    def validate(model, value):
        try:
            return model.model_validate(value)
        except ValidationError as exc:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.") from exc

    def create(self, project_id, request, files=None):
        backend = self.connected_backend()
        if files:
            result = backend.create(project_id, request, files=files)
        else:
            result = backend.create(project_id, request)
        task = self.validate(ManualTaskResponse, result)
        # An assigned task starts at pending-accept so the member can accept it (UC 2.7);
        # a personal task or rework task has no acceptance step and starts at to-do.
        expected_status = "to-do" if (request.personal or request.is_rework) else "pending-accept"
        if (
            task.project_id != project_id
            or task.user_id != request.user_id
            or task.personal is not request.personal
            or task.status != expected_status
        ):
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return task

    def update(self, task_id, request):
        result = self.connected_backend().update(task_id, request)
        task = self.validate(ManualTaskResponse, result)
        if task.id != task_id:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return task

    def add_resource(self, task_id, request):
        result = self.connected_backend().add_resource(task_id, request)
        resource = self.validate(TaskResource, result)
        if resource.task_id != task_id:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return resource

    def remove_resource(self, task_id, resource_id):
        self.connected_backend().remove_resource(task_id, resource_id)
