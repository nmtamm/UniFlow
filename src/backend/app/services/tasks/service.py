"""Task workflows and authorization rules."""

import logging
import asyncio

from typing import Optional, Protocol, Union
from fastapi import status
from pydantic import ValidationError

# Import necessary schemas
from ...schemas.task import (
    ResourceCreate,
    TaskResource,
)
from ...schemas.task import TaskResponse, TaskStatusUpdateRequest

# Import necessary services
from ..external_services import ExternalServices

# Import all necessary repositories
from ..database_services import DatabaseServices

# Import all necessary error classes
from ...error.task import TaskError

from ..storage.uploads import upload_attachments

logger = logging.getLogger(__name__)

__all__ = [
    "TaskBackend",
    "TaskError",
    "TaskService",
]

EDIT_LOCKED_STATUSES = ("in-review", "done")


class TaskBackend(Protocol):
    """Persistence for manual task assignment.

    Permission and status rules live in TaskService, which reads them through
    `task_context` and `role_of`; a backend only has to store and fetch. Check project
    ownership of all related IDs, persist a task and its initial resources atomically,
    and handle assignment notifications in the persistence/notification integration.
    """

    def create(
        self,
        project_id: int,
        request: TaskResponse,
        files=None,
        actor_user_id: Optional[int] = None,
    ) -> int:
        """Create a task with server assigned_time, status pending-accept (to-do when personal)."""
        ...

    def update(self, task_id: int, request: TaskResponse) -> None:
        """Apply only request.model_dump(exclude_unset=True); preserve omitted fields."""
        ...

    def add_resource(
        self, task_id: int, request: ResourceCreate
    ) -> Union[TaskResource, dict]: ...

    def remove_resource(self, task_id: int, resource_id: int) -> None:
        """Check that resource_id belongs to task_id before removing the link."""
        ...

    def list_resources(self, task_id: int) -> list[TaskResource]:
        """Every resource link of a task, each with the id needed to remove it."""
        ...

    def task_context(self, task_id: int) -> Optional[dict]:
        """Read the facts the permission rules need, or None when the task is gone.

        Keys: project_id, status, personal (bool), user_id (the assignee),
        has_children (any task whose parent_task_id is this one).
        """
        ...

    def update_task_status_atomic(
        self,
        task_id: int,
        expected_status: str,
        new_status: str,
        review: Optional[str] = None,
    ) -> bool: ...

    def get_tasks(self, user_id: int, project_id: int) -> list[TaskResponse]: ...

    def delete_task(self, task_id: int, project_id: int) -> None:
        """Delete an owner-owned personal task or a pending-accept official task."""
        ...

    def delete_personal_task(
        self, task_id: int, project_id: int, owner_user_id: int
    ) -> None:
        """Delete a personal task and its dependent rows after verifying ownership."""
        ...

    def update_task_sprint_id(self, task_id: int, sprint_id: Optional[int]) -> None: ...

    def update_task_purpose_id(
        self, task_id: int, purpose_id: Optional[int]
    ) -> None: ...


class TaskService:
    def __init__(
        self,
        backend: Optional[TaskBackend] = None,
    ):
        self.database_services = DatabaseServices()
        self.backend: TaskBackend = (
            backend if backend is not None else self.database_services.tasks
        )
        self.external_services = ExternalServices()

    @staticmethod
    def validate(model, value):
        try:
            return model.model_validate(value)
        except ValidationError as exc:
            raise TaskError(
                502, "Manual task assignment service returned an invalid result."
            ) from exc

    async def create(
        self, project_id, request: TaskResponse, files=None, actor_user_id=None
    ):
        backend = self.backend
        # Step 1: Verify project existence
        project = await asyncio.to_thread(
            self.database_services.projects.get_project, project_id
        )
        if not project:
            raise TaskError(404, f"Project with ID {project_id} not found.")

        # Step 2: Verify that the user is a member of the project
        project_members = await asyncio.to_thread(
            self.database_services.projects.get_project_members, project_id
        )
        if not project_members:
            raise TaskError(404, f"No members found for project with ID {project_id}.")

        if request.user_id not in [member["user_id"] for member in project_members]:
            raise TaskError(
                403,
                f"User with ID {request.user_id} is not a member of project with ID {project_id}.",
            )

        # Verify that user is create their own personal task
        if request.personal and actor_user_id != request.user_id:
            raise TaskError(403, "You can only create a personal task for yourself.")

        # Verify that user is a manager if they are assigning a task to someone else
        manager = await self.is_manager(actor_user_id, project_id)
        if not request.personal and (actor_user_id is None or not manager):
            raise TaskError(403, "Only project managers can assign tasks.")

        # Verify that a rework task has a parent task
        if request.is_rework and request.parent_task_id is None:
            raise TaskError(409, "A rework task must have a project parent task.")

        # Verify that a rework task is being created by a manager
        if request.is_rework and not manager:
            raise TaskError(403, "Only project managers can create rework tasks.")

        # If sprint_id is not None, verify that the sprint exists and belongs to the project
        project_sprints = await asyncio.to_thread(
            self.database_services.organization.get_project_sprints, project_id
        )
        if request.sprint_id is not None and request.sprint_id not in [
            sprint.id for sprint in project_sprints
        ]:
            raise TaskError(
                400,
                "Sprint not found or belongs to another project.",
            )

        # If purpose_id is not None, verify that the purpose exists and belongs to the project
        project_purposes = await asyncio.to_thread(
            self.database_services.organization.get_project_purposes, project_id
        )
        if request.purpose_id is not None and request.purpose_id not in [
            purpose.id for purpose in project_purposes
        ]:
            raise TaskError(
                400,
                "Purpose not found or belongs to another project.",
            )

        kwargs = {}
        if files:
            kwargs["files"] = files
        if actor_user_id is not None:
            kwargs["actor_user_id"] = actor_user_id

        task_id = await asyncio.to_thread(backend.create, project_id, request, **kwargs)

        # Get newly created task and return it
        task = await self.get_task_by_id(project_id=project_id, task_id=task_id)
        return task

    async def context(self, task_id):
        """The task's permission facts, or 404 when it no longer exists."""
        context = await asyncio.to_thread(self.backend.task_context, task_id)
        if not context:
            raise TaskError(404, f"Task with ID {task_id} not found.")
        return context

    async def is_manager(self, user_id, project_id):
        role = await asyncio.to_thread(
            self.database_services.projects.get_role, user_id, project_id
        )
        return bool(role) and role.lower() == "manager"

    async def require_manager(self, user_id, project_id):
        manager = await self.is_manager(user_id, project_id)
        if not manager:
            raise TaskError(403, "Only managers can modify core task details")

    @staticmethod
    def require_open(context):
        """A task under review or already finished keeps the state the reviewer saw."""
        if context.get("status") in EDIT_LOCKED_STATUSES:
            raise TaskError(409, "A task in review or done can no longer be edited.")

    async def update(self, task_id, request, user_id, project_id):
        context = await self.context(task_id)
        if context.get("personal"):
            if context.get("user_id") != user_id:
                raise TaskError(403, "You do not own this personal task.")
            if "user_id" in request.model_fields_set:
                raise TaskError(400, "A personal task cannot be reassigned.")
        else:
            await self.require_manager(user_id, context["project_id"])
            self.require_open(context)
            if (
                "description" in request.model_fields_set
                and request.description is None
            ):
                raise TaskError(400, "An official task description cannot be cleared.")

        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )

        # Step 3: Verify parent task id is valid if provided
        if request.parent_task_id is not None:
            parent_task = next(
                (task for task in tasks if task.id == request.parent_task_id), None
            )
            if parent_task is None:
                raise TaskError(
                    400,
                    f"Parent task with ID {request.parent_task_id} not found in project {project_id}.",
                )

        # Step 4: Verify sprint id is valid if provided
        if request.sprint_id is not None:
            project_sprints = await asyncio.to_thread(
                self.database_services.organization.get_project_sprints, project_id
            )
            if request.sprint_id not in [sprint.id for sprint in project_sprints]:
                raise TaskError(
                    400,
                    "Sprint not found or belongs to another project.",
                )

        # Step 5: Verify purpose id is valid if provided
        if request.purpose_id is not None:
            project_purposes = await asyncio.to_thread(
                self.database_services.organization.get_project_purposes, project_id
            )
            if request.purpose_id not in [purpose.id for purpose in project_purposes]:
                raise TaskError(
                    400,
                    "Purpose not found or belongs to another project.",
                )

        await asyncio.to_thread(self.backend.update, task_id, request)

        # Get newly updated task and return it
        task = next((task for task in tasks if task.id == task_id), None)
        if task is None:
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )
        return task

    async def may_reach(self, context, user_id):
        """The owner of a personal task, or the assignee or a manager of a project task."""
        if context.get("user_id") == user_id:
            return True
        if context.get("personal"):
            return False
        return await self.is_manager(user_id, context["project_id"])

    async def require_resource_access(self, task_id, user_id):
        """Resources belong to the work, so the assignee may change them too."""
        context = await self.context(task_id)
        if not self.may_reach(context, user_id):
            raise TaskError(
                403,
                "Only the assigned member or a project manager can change resources",
            )
        self.require_open(context)
        return context

    async def list_resources(self, task_id, user_id, project_id):
        """Reading links follows reading the task: any project member, or a personal owner."""
        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )

        context = await self.context(task_id)
        readable = context.get("user_id") == user_id or (
            not context.get("personal")
            and bool(
                await asyncio.to_thread(
                    self.database_services.projects.get_role,
                    user_id,
                    context["project_id"],
                )
            )
        )
        if not readable:
            raise TaskError(403, "You cannot read this task.")

        resources = await asyncio.to_thread(self.backend.list_resources, task_id)

        # Step 3: Get the url for attachments if the string does not start with "http" or "https"
        for resource in resources:
            if not resource.link.startswith(("http://", "https://")):
                resource.link = self.external_services.backblaze.get_backblaze_url(
                    resource.link
                )
        return resources
        # return self.backend.list_resources(task_id)

    async def add_resource(self, task_id, request, user_id, project_id):
        await self.require_resource_access(task_id, user_id)

        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404,
                f"Task with ID {task_id} not found in project {project_id}.",
            )

        result = await asyncio.to_thread(self.backend.add_resource, task_id, request)
        return result

    async def add_resource_files(self, task_id, files, user_id, project_id):
        """Attach uploaded files to a saved task, one resource row per file.

        The link form of this route cannot do it: a file's stored value is a Backblaze
        object key the client never sees, so it has to be minted here rather than sent.
        The upload happens before anything is written, so a storage failure leaves the
        task's resources exactly as they were instead of half-changed.

        The keys are returned as stored, unsigned — the same thing ``add_resource``
        returns for a pasted link. ``list_resources`` is what signs them for display.
        """
        await self.require_resource_access(task_id, user_id)

        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404,
                f"Task with ID {task_id} not found in project {project_id}.",
            )

        keys = upload_attachments(
            files,
            self.external_services.backblaze.upload_stream_to_backblaze,
            lambda filename, exc: TaskError(
                502, f"Failed to upload file '{filename}' to storage."
            ),
        )
        if not keys:
            raise TaskError(400, "Attach at least one file.")

        created = []
        for key in keys:
            row = await asyncio.to_thread(
                self.backend.add_resource, task_id, ResourceCreate(link=key)
            )
            if row:
                created.append(self.validate(TaskResource, row))
        return created

    async def remove_resource(self, task_id, resource_id, user_id, project_id):
        await self.require_resource_access(task_id, user_id)

        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404,
                f"Task with ID {task_id} not found in project {project_id}.",
            )

        await asyncio.to_thread(self.backend.remove_resource, task_id, resource_id)

    async def delete_task(self, user_id, project_id, task_id):
        """Delete a personal task as its owner, or a pending task as its manager."""
        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )

        context = await self.context(task_id)
        # Step 3: Check if the task is personal and if the user is the owner
        if context.get("personal"):
            if context.get("user_id") != user_id:
                raise TaskError(403, "You do not own this personal task.")
            if context.get("has_children"):
                raise TaskError(409, "A task with child tasks cannot be deleted.")
            await asyncio.to_thread(
                self.backend.delete_personal_task, task_id, project_id, user_id
            )
            return
        await self.require_manager(user_id, project_id)
        if context.get("status") != "pending-accept":
            raise TaskError(
                409, "Only a task still waiting for acceptance can be deleted."
            )
        if context.get("has_children"):
            raise TaskError(409, "Delete the rework tasks of this task first.")
        await asyncio.to_thread(self.backend.delete_task, task_id, project_id)

    async def accept_task_service(
        self,
        task_id: int,
        user_id: int,
        project_id: int,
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

        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )

        task_backend = self.backend
        task = next((task for task in tasks if task.id == task_id), None)
        if task is None:
            raise TaskError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task with ID {task_id} not found.",
            )

        # Step 3: Check if only the assignee can accept the task
        if user_id is not None and task.user_id != user_id:
            raise TaskError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User {user_id} is not authorized to accept Task {task_id} (assigned to User {task.user_id}).",
            )

        # Step 4: Get the url for attachments if the string does not start with "http" or "https"
        if task.attachments:
            task.attachments = [
                (
                    self.external_services.backblaze.get_backblaze_url(attachment)
                    if not attachment.startswith(("http://", "https://"))
                    else attachment
                )
                for attachment in task.attachments
            ]

        # Step 5: Handle status transitions
        if task.status == "pending-accept":
            success = await asyncio.to_thread(
                task_backend.update_task_status_atomic,
                task_id,
                expected_status=task.status,
                new_status="to-do",
            )
            if not success:
                raise TaskError(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to update task status in database.",
                )
            task.status = "to-do"
        elif task.status == "to-do":
            pass
        else:
            raise TaskError(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Task {task_id} is in '{task.status}' status, cannot be accepted.",
            )

        return task

    async def update_task_status_service(
        self,
        task_id: int,
        request: TaskStatusUpdateRequest,
        user_id: int,
        project_id: int,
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

        # Step 1: Get project tasks
        tasks = await asyncio.to_thread(
            self.backend.get_project_tasks, project_id=project_id
        )

        # Step 2: Check if the task_id exists in the list of tasks
        if not any(task.id == task_id for task in tasks):
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )

        task_backend = self.backend
        task = next((task for task in tasks if task.id == task_id), None)
        if task is None:
            raise TaskError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Task with ID {task_id} not found.",
            )

        if task.status != request.expected_status:
            raise TaskError(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Task status conflict: expected '{request.expected_status}', but current status is '{task.status}'.",
            )

        if ALLOWED_NEXT_STATUS.get(task.status) != request.status:
            raise TaskError(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid status transition from '{task.status}' to '{request.status}'. Workflow must progress sequentially.",
            )

        # Get the url for attachments if the string does not start with "http" or "https"
        if task.resources:
            task.resources = [
                (
                    self.external_services.backblaze.get_backblaze_url(attachment)
                    if not attachment.startswith(("http://", "https://"))
                    else attachment
                )
                for attachment in task.resources
            ]

        is_assignee = user_id == task.user_id
        if task.personal:
            if not is_assignee:
                raise TaskError(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only the task owner can move personal tasks.",
                )
        else:
            if request.status in ("on-going", "in-review"):
                if not is_assignee:
                    raise TaskError(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only the task assignee can move this task to on-going or in-review.",
                    )
            elif request.status == "done":
                manager = await self.is_manager(user_id, task.project_id)
                if not manager:
                    raise TaskError(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only project managers can approve a project task to done.",
                    )
                if task.status == "in-review":
                    review = (request.review or "").strip()
                    if not review:
                        raise TaskError(
                            status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Your review is required when approving a project task.",
                        )

        normalized_review = None
        if request.review is not None:
            trimmed_review = request.review.strip()
            if trimmed_review:
                normalized_review = trimmed_review

        success = await asyncio.to_thread(
            task_backend.update_task_status_atomic,
            task_id,
            request.expected_status,
            request.status,
            normalized_review,
        )
        if not success:
            raise TaskError(
                status_code=status.HTTP_409_CONFLICT,
                detail="Failed to update task status. Task may have been updated concurrently or blocked by open subtasks.",
            )
        task.status = request.status
        if request.status == "done":
            task.review = normalized_review
        return task

    # Summary: This function retrieves tasks for user command in social platforms
    async def get_tasks(self, messaging_account_id: str, server_id: str, status=None):
        if server_id:
            # Step 1: Get user ID
            user_id = await asyncio.to_thread(
                self.database_services.auth.get_user_id_by_messaging_account,
                str(messaging_account_id),
                str(server_id),
            )

            if not user_id:
                return "You are not associated with any project. Please join a project first."

            # Step 2: Get project ID
            project_id = await asyncio.to_thread(
                self.database_services.projects.get_project_id, server_id
            )

            # Step 2: Get tasks
            tasks = await asyncio.to_thread(self.backend.get_tasks, user_id, project_id)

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
                    # Send 2000 charactors per messsage
                    if len(task_info) > 2000:
                        task_info = "\n".join(
                            [
                                f"{task['id']}: {task['title']}\n{task['description']}\nDeadline: {task['due_date']}"
                                for task in tasks[:10]
                            ]
                        )
                        task_info += "\n\nPlease check the task board for more tasks."
                    return (
                        f"Your {status} tasks:\n{task_info}"
                        if task_info
                        else f"You have no {status} tasks."
                    )
                if len(task_info) > 2000:
                    task_info = "\n".join(
                        [
                            f"{task['id']}: {task['title']}\n{task['description']}\nDeadline: {task['due_date']}"
                            for task in tasks[:10]
                        ]
                    )
                    task_info += "\n\nPlease check the task board for more tasks."
                return f"Your tasks:\n{task_info}"
            else:
                return "You have no tasks assigned."
        else:
            return "This command can only be used in a server."

    async def get_project_tasks(self, project_id: int):
        """Retrieve all tasks for a given project."""
        return await asyncio.to_thread(self.backend.get_project_tasks, project_id)

    async def get_task_by_id(
        self, project_id: int, task_id: int
    ) -> Optional[TaskResponse]:
        # Step 1: Get project tasks
        tasks = await self.get_project_tasks(project_id)

        # Step 2: Return the task with the given task_id if it exists in the list of tasks
        task = next((task for task in tasks if task.id == task_id), None)

        if task is None:
            raise TaskError(
                404, f"Task with ID {task_id} not found in project {project_id}."
            )
        return task

    async def update_task_sprint_id(
        self,
        task_id: int,
        sprint_id: Optional[int],
    ):
        await asyncio.to_thread(self.backend.update_task_sprint_id, task_id, sprint_id)

    async def update_task_purpose_id(
        self,
        task_id: int,
        purpose_id: Optional[int],
    ):
        await asyncio.to_thread(
            self.backend.update_task_purpose_id, task_id, purpose_id
        )
