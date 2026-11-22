"""Service layer and backend contract for Personal Task Creation (UC 2.8)."""

from typing import Optional, Protocol, Union

from pydantic import ValidationError

from ..schemas.personal_tasks import (
    PersonalResourceCreate,
    PersonalTaskCreate,
    PersonalTaskResource,
    PersonalTaskResponse,
    PersonalTaskUpdate,
)


class PersonalTaskError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class PersonalTaskBackend(Protocol):
    """Persistence contract for personal tasks (personal = 1).

    Both Manager and Member actors may manage their own personal tasks.
    Implementations must enforce ownership (task.personal = 1 and task.user_id == actor)
    and exclude personal tasks from official project metrics.
    """

    def create(
        self, project_id: int, request: PersonalTaskCreate
    ) -> Union[PersonalTaskResponse, dict]:
        """Create a personal task (personal=1, status='to-do') with server assigned_time."""
        ...

    def list_by_user(
        self, project_id: int, user_id: int
    ) -> list[Union[PersonalTaskResponse, dict]]:
        """List all personal tasks (personal=1) owned by user_id in project_id."""
        ...

    def update(
        self, task_id: int, request: PersonalTaskUpdate
    ) -> Union[PersonalTaskResponse, dict]:
        """Apply only request.model_dump(exclude_unset=True) after verifying ownership."""
        ...

    def delete(self, task_id: int, user_id: int) -> None:
        """Delete a personal task and its attached resources after verifying ownership."""
        ...

    def add_resource(
        self, task_id: int, request: PersonalResourceCreate
    ) -> Union[PersonalTaskResource, dict]:
        """Attach a resource link to a personal task after verifying ownership."""
        ...

    def remove_resource(self, task_id: int, resource_id: int, user_id: int) -> None:
        """Remove a resource link belonging to task_id after verifying ownership."""
        ...


class PersonalTaskService:
    """Application service enforcing UC 2.8 personal task invariants."""

    def __init__(self, backend: Optional[PersonalTaskBackend] = None):
        self.backend = backend

    def connected_backend(self) -> PersonalTaskBackend:
        if self.backend is None:
            raise PersonalTaskError(503, "Personal task service is not connected.")
        return self.backend

    @staticmethod
    def validate(model, value):
        try:
            return model.model_validate(value)
        except ValidationError as exc:
            raise PersonalTaskError(502, "Personal task service returned an invalid result.") from exc

    def create(
        self, project_id: int, request: PersonalTaskCreate, files: Optional[list] = None
    ) -> PersonalTaskResponse:
        backend = self.connected_backend()
        if files:
            result = backend.create(project_id, request, files=files)
        else:
            result = backend.create(project_id, request)
        task = self.validate(PersonalTaskResponse, result)
        expected_status = "to-do" if request.personal else "pending-accept"
        if (
            task.project_id != project_id
            or task.user_id != request.user_id
            or task.personal is not request.personal
            or task.status != expected_status
        ):
            raise PersonalTaskError(502, "Personal task service returned an invalid result.")
        return task

    def list_by_user(self, project_id: int, user_id: int) -> list[PersonalTaskResponse]:
        results = self.connected_backend().list_by_user(project_id, user_id)
        if not isinstance(results, list):
            raise PersonalTaskError(502, "Personal task service returned an invalid result.")
        tasks: list[PersonalTaskResponse] = []
        for item in results:
            task = self.validate(PersonalTaskResponse, item)
            if task.project_id != project_id or task.user_id != user_id or task.personal is not True:
                raise PersonalTaskError(502, "Personal task service returned an invalid result.")
            tasks.append(task)
        return tasks

    def update(self, task_id: int, request: PersonalTaskUpdate) -> PersonalTaskResponse:
        result = self.connected_backend().update(task_id, request)
        task = self.validate(PersonalTaskResponse, result)
        if task.id != task_id or task.user_id != request.user_id or task.personal is not True:
            raise PersonalTaskError(502, "Personal task service returned an invalid result.")
        return task

    def delete(self, task_id: int, user_id: int) -> None:
        self.connected_backend().delete(task_id, user_id)

    def add_resource(self, task_id: int, request: PersonalResourceCreate) -> PersonalTaskResource:
        result = self.connected_backend().add_resource(task_id, request)
        resource = self.validate(PersonalTaskResource, result)
        if resource.task_id != task_id:
            raise PersonalTaskError(502, "Personal task service returned an invalid result.")
        return resource

    def remove_resource(self, task_id: int, resource_id: int, user_id: int) -> None:
        self.connected_backend().remove_resource(task_id, resource_id, user_id)
