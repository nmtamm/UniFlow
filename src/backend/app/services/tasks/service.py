"""Task workflows and authorization rules."""

import logging
from typing import Optional, Protocol, Union

from fastapi import HTTPException, status
from pydantic import ValidationError

from ...schemas.manual_tasks import (
    ManualTaskCreate, ManualTaskResponse, ManualTaskUpdate, ResourceCreate, TaskResource,
)
from ...schemas.task import TaskResponse, TaskStatusUpdateRequest
from ..messaging.repository import MessagingRepository
from ..projects.repository import ProjectRepository
from ..storage.backblaze import BackblazeStorageBackend

from .repository import ManualTaskError, ManualTaskRepository

logger = logging.getLogger(__name__)

__all__ = [
    "ManualTaskBackend",
    "ManualTaskError",
    "ManualTaskService",
]

EDIT_LOCKED_STATUSES = ("in-review", "done")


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

    def get_task_by_id(self, task_id: int) -> Optional[TaskResponse]:
        ...

    def update_task_status_to_todo(self, task_id: int) -> bool:
        ...

    def update_task_status_atomic(
        self,
        task_id: int,
        expected_status: str,
        new_status: str,
        review: Optional[str] = None,
    ) -> bool:
        ...

    def get_tasks(self, user_id: int, project_id: int) -> list[dict]:
        ...

    def delete_task(self, task_id: int, project_id: int) -> None:
        """Delete an owner-owned personal task or a pending-accept official task."""
        ...

    def delete_personal_task(self, task_id: int, project_id: int, owner_user_id: int) -> None:
        """Delete a personal task and its dependent rows after verifying ownership."""
        ...

class ManualTaskService:
    def __init__(
        self,
        backend: Optional[ManualTaskBackend] = None,
    ):
        self.backend: ManualTaskBackend = (
            backend if backend is not None else ManualTaskRepository()
        )


    @staticmethod
    def validate(model, value):
        try:
            return model.model_validate(value)
        except ValidationError as exc:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.") from exc

    def create(self, project_id, request, files=None, actor_user_id=None):
        backend = self.backend
        if request.personal and actor_user_id != request.user_id:
            raise ManualTaskError(403, "You can only create a personal task for yourself.")
        if not request.personal and (
            actor_user_id is None
            or not self.is_manager(actor_user_id, project_id)
        ):
            raise ManualTaskError(403, "Only project managers can assign tasks.")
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
        context = self.backend.task_context(task_id)
        if not context:
            raise ManualTaskError(404, f"Task with ID {task_id} not found.")
        return context

    def is_manager(self, user_id, project_id):
        role = self.backend.role_of(user_id, project_id)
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
        if context.get("personal"):
            if context.get("user_id") != user_id:
                raise ManualTaskError(403, "You do not own this personal task.")
            if "user_id" in request.model_fields_set:
                raise ManualTaskError(400, "A personal task cannot be reassigned.")
        else:
            self.require_manager(user_id, context["project_id"])
            self.require_open(context)
            if "description" in request.model_fields_set and request.description is None:
                raise ManualTaskError(400, "An official task description cannot be cleared.")
        result = self.backend.update(task_id, request)
        task = self.validate(ManualTaskResponse, result)
        if (
            task.id != task_id
            or task.personal is not bool(context.get("personal"))
            or (task.personal and task.user_id != user_id)
        ):
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return task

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
            and bool(self.backend.role_of(user_id, context["project_id"]))
        )
        if not readable:
            raise ManualTaskError(403, "You cannot read this task.")
        return [
            self.validate(TaskResource, item)
            for item in self.backend.list_resources(task_id) or []
        ]

    def add_resource(self, task_id, request, user_id):
        self.require_resource_access(task_id, user_id)
        result = self.backend.add_resource(task_id, request)
        resource = self.validate(TaskResource, result)
        if resource.task_id != task_id:
            raise ManualTaskError(502, "Manual task assignment service returned an invalid result.")
        return resource

    def remove_resource(self, task_id, resource_id, user_id):
        self.require_resource_access(task_id, user_id)
        self.backend.remove_resource(task_id, resource_id)

    def delete_task(self, user_id, project_id, task_id):
        """Delete a personal task as its owner, or a pending task as its manager."""
        context = self.context(task_id)
        if context["project_id"] != project_id:
            raise ManualTaskError(404, f"Task with ID {task_id} not found.")
        if context.get("personal"):
            if context.get("user_id") != user_id:
                raise ManualTaskError(403, "You do not own this personal task.")
            if context.get("has_children"):
                raise ManualTaskError(409, "A task with child tasks cannot be deleted.")
            self.backend.delete_personal_task(task_id, project_id, user_id)
            return
        self.require_manager(user_id, project_id)
        if context.get("status") != "pending-accept":
            raise ManualTaskError(
                409, "Only a task still waiting for acceptance can be deleted."
            )
        if context.get("has_children"):
            raise ManualTaskError(409, "Delete the rework tasks of this task first.")
        self.backend.delete_task(task_id, project_id)

    def accept_task_service(
        self,
        task_id: int,
        user_id: Optional[int] = None,
        project_id: Optional[int] = None,
    ) -> TaskResponse:
        """
        Business service for a member accepting an assigned task (Accept Task) on the Task Board.
        According to the Task Board REST API contract:
        - Verifies task existence in the database (404 Not Found).
        - Checks project association: if project_id is provided, task must belong to that project (404 Not Found).
        - Checks authorization: user_id (if provided) must match the task assignee (403 Forbidden).
        - Checks current status:
          * If 'pending-accept': update status to 'to-do' in database.
          * If already 'to-do': idempotent success, return current task data (200 OK).
          * If in another status ('on-going', 'in-review', 'done'): reject with 409 Conflict.
        - Returns the full updated TaskResponse object.
        """

        task_backend = self.backend
        task = task_backend.get_task_by_id(task_id)
        if task is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task with ID {task_id} not found.",
            )

        # Get the url for attachments if the string does not start with "http" or "https"
        if task.attachments:
            task.attachments = [
                BackblazeStorageBackend().get_backblaze_url(attachment)
                if not attachment.startswith(("http://", "https://"))
                else attachment
                for attachment in task.attachments
            ]

        if project_id is not None and task.project_id != project_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task {task_id} does not belong to project {project_id}.",
            )
        if user_id is not None and task.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User {user_id} is not authorized to accept Task {task_id} (assigned to User {task.user_id}).",
            )

        if task.status == "pending-accept":
            success = task_backend.update_task_status_to_todo(task_id)
            if not success:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to update task status in database.",
                )
            task.status = "to-do"
        elif task.status == "to-do":
            pass
        else:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Task {task_id} is in '{task.status}' status, cannot be accepted.",
            )

        return task

    def update_task_status_service(
        self,
        task_id: int,
        request: TaskStatusUpdateRequest,
        user_id: Optional[int] = None,
        project_id: Optional[int] = None,
    ) -> TaskResponse:
        """
        Business service to update a task's status with optimistic locking (Kanban workflow).
        According to the Task Board REST API contract:
        - Verifies task existence in database (404 Not Found).
        - Checks project association: if project_id is provided, task must belong to project (404 Not Found).
        - Checks expected_status against current database status for optimistic concurrency control (409 Conflict).
        - Validates sequential progression: to-do -> on-going -> in-review -> done (409 Conflict).
        - Enforces role-based permissions:
          * to-do -> on-going: Assignee only.
          * on-going -> in-review: Assignee only.
          * in-review -> done: Project Manager only (for project tasks) or Owner (for personal tasks).
        - Atomically updates status in the database.
        - Returns the full updated TaskResponse.
        """
        # Allowed sequential transitions for execution states
        ALLOWED_NEXT_STATUS = {
            "to-do": "on-going",
            "on-going": "in-review",
            "in-review": "done",
            "pending-accept": "to-do",  # For acceptance flow
        }

        task_backend = self.backend
        task = task_backend.get_task_by_id(task_id)
        if task is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task with ID {task_id} not found.",
            )

        # Get the url for attachments if the string does not start with "http" or "https"
        if task.attachments:
            task.attachments = [
                BackblazeStorageBackend().get_backblaze_url(attachment)
                if not attachment.startswith(("http://", "https://"))
                else attachment
                for attachment in task.attachments
            ]

        if project_id is not None and task.project_id != project_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task {task_id} does not belong to project {project_id}.",
            )

        if task.status != request.expected_status:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Task status conflict: expected '{request.expected_status}', but current status is '{task.status}'.",
            )

        if ALLOWED_NEXT_STATUS.get(task.status) != request.status:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid status transition from '{task.status}' to '{request.status}'. Workflow must progress sequentially.",
            )

        if user_id is not None:
            is_assignee = user_id == task.user_id
            if task.personal:
                if not is_assignee:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only the task owner can move personal tasks.",
                    )
            else:
                role = ProjectRepository().get_role(user_id, task.project_id)
                is_manager = bool(role and role.lower() == "manager")

                if request.status in ("on-going", "in-review"):
                    if not is_assignee:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Only the task assignee can move this task to on-going or in-review.",
                        )
                elif request.status == "done":
                    if not is_manager:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Only project managers can approve a project task to done.",
                        )
                    if task.status == "in-review":
                        review = (request.review or "").strip()
                        if not review:
                            raise HTTPException(
                                status_code=status.HTTP_400_BAD_REQUEST,
                                detail="Your review is required when approving a project task.",
                            )

        normalized_review = None
        if request.review is not None:
            trimmed_review = request.review.strip()
            if trimmed_review:
                normalized_review = trimmed_review

        success = task_backend.update_task_status_atomic(
            task_id,
            request.expected_status,
            request.status,
            normalized_review,
        )
        if not success:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Failed to update task status. Task may have been updated concurrently or blocked by open subtasks.",
            )
        task.status = request.status
        if request.status == "done":
            task.review = normalized_review
        return task

    def get_tasks(self, messaging_account_id: str, server_id: str, status=None):
        if server_id:
            # Step 1: Get project ID
            user_id = MessagingRepository().get_user_id(
                str(messaging_account_id), str(server_id)
            )

            if not user_id:
                return (
                    "You are not associated with any project. Please join a project first."
                )

            # Step 2: Get project ID
            project_id = ProjectRepository().get_project_id(server_id)

            # Step 2: Get tasks
            tasks = self.backend.get_tasks(user_id, project_id)

            # Step 3: Send task information to the user
            if tasks:
                if status:
                    tasks = [task for task in tasks if task["status"] == status]
                task_info = "\n".join(
                    [
                        f"{task['id']}: {task['title']}\n{task['description']}\nDeadline: {task['due_date']}"
                        for task in tasks
                    ]
                )
                if status:
                    return (
                        f"Your {status} tasks:\n{task_info}"
                        if task_info
                        else f"You have no {status} tasks."
                    )
                return f"Your tasks:\n{task_info}"
            else:
                return "You have no tasks assigned."
        else:
            return "This command can only be used in a server."
