from typing import Optional
from fastapi import APIRouter, HTTPException, status
from google import genai
from .database_services import (
    get_server_platform,
    get_project_sprint_names,
    get_project_purpose_descriptions,
    save_extracted_task,
    save_extracted_task_resource,
    get_project_id,
    get_server_id,
    get_role,
    get_task_by_id,
    update_task_status_to_todo,
    update_task_status_atomic,
    get_user_id,
    get_tasks as get_tasks_service,
    update_latest_extraction_time,
)
from ..schemas.task import TaskResponse, TaskStatusUpdateRequest
from .discord_services import get_messages as get_discord_messages
from .telegram_services import get_messages as get_telegram_messages
from .gemini_services import extract_task as gemini_extract_task
import json
import logging
import asyncio

logger = logging.getLogger(__name__)

router = APIRouter()


def accept_task_service(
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

    task = get_task_by_id(task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task with ID {task_id} not found.",
        )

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
        success = update_task_status_to_todo(task_id)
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
    }

    task = get_task_by_id(task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task with ID {task_id} not found.",
        )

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
            role = get_role(user_id, task.project_id)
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

    success = update_task_status_atomic(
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


async def auto_extract_task(client: genai.Client, project_id: int):
    # Step 1: Get the platform of the server
    platform = get_server_platform(project_id)

    if platform is None:
        raise ValueError(f"Server with ID {project_id} not found.")

    # Step 2: Get server_id
    server_id = get_server_id(project_id)

    # Step 2: Get messages
    if platform == "Discord":
        messages = await get_discord_messages(server_id)
    elif platform == "Telegram":
        messages = get_telegram_messages(server_id)

    # Step 3: Get sprint of the server
    sprints = get_project_sprint_names(project_id)

    # Step 4: Get purpose of the server
    purposes = get_project_purpose_descriptions(project_id)

    # Step 5: Call the Gemini API to extract tasks
    batch_size = 200
    total_tasks = []
    for batch_index, i in enumerate(
            range(0, len(messages), batch_size),
            start=1,
        ):
        batch_messages = messages[i: i + batch_size]

        # tasks = gemini_extract_task(client, purposes, sprints, batch_messages)

        tasks = await asyncio.to_thread(
            gemini_extract_task, client, purposes, sprints, batch_messages,)
        
        if tasks is None:
            logger.warning(
                "No tasks extracted from batch %d to %d",
                i,
                i + 200,
            )
            continue

        if tasks.no_task_reason is not None:
            logger.info(f"No tasks extracted: {tasks.no_task_reason}")
            continue

        refined_tasks = tasks.tasks if tasks.tasks else []
        if not refined_tasks:
            logger.info("No tasks extracted from batch %d to %d", i, i + 200)
            continue

        if project_id is None:
            raise ValueError(f"Project ID for server {server_id} not found.")

        # Step 6: Save the extracted tasks to the database
        for task in refined_tasks:
            save_extracted_task(task, project_id)

        # Step 7: Update total tasks
        total_tasks.extend(refined_tasks)

    # Step 8: Update the latest extraction time for the server in the database
    update_latest_extraction_time(server_id)

    return total_tasks


def get_tasks(messaging_account_id: str, server_id: str, status=None):
    if server_id:
        # Step 1: Get project ID
        user_id = get_user_id(str(messaging_account_id), str(server_id))

        if not user_id:
            return (
                "You are not associated with any project. Please join a project first."
            )

        # Step 2: Get project ID
        project_id = get_project_id(server_id)

        # Step 2: Get tasks
        tasks = get_tasks_service(user_id, project_id)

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
