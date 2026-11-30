"""HTTP boundary for a separately implemented authorized assignment backend."""

from typing import Optional, Protocol, Union

from pydantic import ValidationError

from ..schemas.manual_tasks import (
    ManualTaskCreate, ManualTaskResponse, ManualTaskUpdate, ResourceCreate, TaskResource,
)


# A task the manager is reviewing, or has signed off, keeps the shape the decision was made on.
EDIT_LOCKED_STATUSES = ("in-review", "done")


class ManualTaskError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ManualTaskBackend(Protocol):
    """Persistence for manual task assignment.

    Permission and status rules live in ManualTaskService, which reads them through
    `task_context` and `role_of`; a backend only has to store and fetch. Check project
    ownership of all related IDs, persist a task and its initial resources atomically,
    and handle assignment notifications in the persistence/notification integration.
    """

    def create(
        self,
        project_id: int,
        request: ManualTaskCreate,
        files=None,
        actor_user_id: Optional[int] = None,
    ) -> Union[ManualTaskResponse, dict]:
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

    def list_resources(self, task_id: int) -> list:
        """Every resource link of a task, each with the id needed to remove it."""
        ...

    def task_context(self, task_id: int) -> Optional[dict]:
        """Read the facts the permission rules need, or None when the task is gone.

        Keys: project_id, status, personal (bool), user_id (the assignee),
        has_children (any task whose parent_task_id is this one).
        """
        ...

    def role_of(self, user_id: int, project_id: int) -> Optional[str]:
        """The caller's role name in that project, or None when they hold none."""
        ...

    def delete_task(self, task_id: int, project_id: int) -> None:
        """Delete a pending-accept official task and its dependent rows in one transaction."""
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

    def create(self, project_id, request, files=None, actor_user_id=None):
        backend = self.connected_backend()
        kwargs = {}
        if files:
            kwargs["files"] = files
        if actor_user_id is not None:
            kwargs["actor_user_id"] = actor_user_id
        result = backend.create(project_id, request, **kwargs)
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

    def context(self, task_id):
        """The task's permission facts, or 404 when it no longer exists."""
        context = self.connected_backend().task_context(task_id)
        if not context:
            raise ManualTaskError(404, f"Task with ID {task_id} not found.")
        return context

    def is_manager(self, user_id, project_id):
        role = self.connected_backend().role_of(user_id, project_id)
        return bool(role) and role.strip().lower() == "manager"

    def require_manager(self, user_id, project_id):
        if not self.is_manager(user_id, project_id):
            raise ManualTaskError(403, "Only managers can modify core task details")

    @staticmethod
    def require_open(context):
        """A task under review or already finished keeps the state the reviewer saw."""
        if context.get("status") in EDIT_LOCKED_STATUSES:
            raise ManualTaskError(409, "A task in review or done can no longer be edited.")

    def update(self, task_id, request, user_id):
        context = self.context(task_id)
        self.require_project_task(context, "Update")
        self.require_manager(user_id, context["project_id"])
        self.require_open(context)
        result = self.connected_backend().update(task_id, request)
        task = self.validate(ManualTaskResponse, result)
        if task.id != task_id:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return task

    @staticmethod
    def require_project_task(context, action):
        """A personal task is private to its owner and has its own routes."""
        if context.get("personal"):
            raise ManualTaskError(
                409,
                f"{action} a personal task through /api/personal-tasks/{{task_id}}.",
            )

    def may_reach(self, context, user_id):
        """The owner of a personal task, or the assignee or a manager of a project task."""
        if context.get("user_id") == user_id:
            return True
        if context.get("personal"):
            return False
        return self.is_manager(user_id, context["project_id"])

    def require_resource_access(self, task_id, user_id):
        """Resources belong to the work, so the assignee may change them too."""
        context = self.context(task_id)
        if not self.may_reach(context, user_id):
            raise ManualTaskError(
                403, "Only the assigned member or a project manager can change resources"
            )
        self.require_open(context)
        return context

    def list_resources(self, task_id, user_id):
        """Reading links follows reading the task: any project member, or a personal owner."""
        context = self.context(task_id)
        readable = context.get("user_id") == user_id or (
            not context.get("personal")
            and bool(self.connected_backend().role_of(user_id, context["project_id"]))
        )
        if not readable:
            raise ManualTaskError(403, "You cannot read this task.")
        return [
            self.validate(TaskResource, item)
            for item in self.connected_backend().list_resources(task_id) or []
        ]

    def add_resource(self, task_id, request, user_id):
        self.require_resource_access(task_id, user_id)
        result = self.connected_backend().add_resource(task_id, request)
        resource = self.validate(TaskResource, result)
        if resource.task_id != task_id:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return resource

    def remove_resource(self, task_id, resource_id, user_id):
        self.require_resource_access(task_id, user_id)
        self.connected_backend().remove_resource(task_id, resource_id)

    def delete_task(self, user_id, project_id, task_id):
        """Drop a task created by mistake, while the assignee has not accepted it yet."""
        context = self.context(task_id)
        if context["project_id"] != project_id:
            raise ManualTaskError(404, f"Task with ID {task_id} not found.")
        self.require_manager(user_id, project_id)
        self.require_project_task(context, "Delete")
        if context.get("status") != "pending-accept":
            raise ManualTaskError(
                409, "Only a task still waiting for acceptance can be deleted."
            )
        if context.get("has_children"):
            raise ManualTaskError(409, "Delete the rework tasks of this task first.")
        self.connected_backend().delete_task(task_id, project_id)
