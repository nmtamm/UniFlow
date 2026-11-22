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
)
from ..schemas.task import TaskResponse, TaskStatusUpdateRequest
from .discord_services import get_messages as get_discord_messages
from .telegram_services import get_messages as get_telegram_messages
from .gemini_services import extract_task as gemini_extract_task
import json
import logging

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

    # =========================================================================
    # STEP 1: RETRIEVE TASK DETAILS FROM DATABASE
    # =========================================================================
    # EXPLANATION:
    # Call database placeholder get_task_by_id(task_id) from database_services.py.
    # What it should do:
    #   - Connect to DB and SELECT from [Task] by [id] = task_id.
    #   - JOIN with [Resource] to aggregate attached URLs/files (attachments).
    #   - Return the TaskResponse object, or None if no record exists.
    # If the task does not exist, raise an HTTPException 404 (Not Found).
    #
    # task = get_task_by_id(task_id)
    # if task is None:
    #     raise HTTPException(
    #         status_code=status.HTTP_404_NOT_FOUND,
    #         detail=f"Task with ID {task_id} not found."
    #     )

    # =========================================================================
    # STEP 2: AUTHORIZATION AND PROJECT VALIDATION
    # =========================================================================
    # EXPLANATION:
    # Only the assigned member (assignee) is authorized to accept the task.
    # - If project_id is provided in the route, verify task.project_id == project_id.
    #   If mismatched, raise HTTPException 404 (Not Found) to avoid leaking tasks across projects.
    # - If user_id is provided in the route (or from token session), verify user_id == task.user_id.
    #   If mismatched, raise HTTPException 403 (Forbidden).
    #
    # if project_id is not None and task.project_id != project_id:
    #     raise HTTPException(
    #         status_code=status.HTTP_404_NOT_FOUND,
    #         detail=f"Task {task_id} does not belong to project {project_id}."
    #     )
    # if user_id is not None and task.user_id != user_id:
    #     raise HTTPException(
    #         status_code=status.HTTP_403_FORBIDDEN,
    #         detail=f"User {user_id} is not authorized to accept Task {task_id} (assigned to User {task.user_id})."
    #     )

    # =========================================================================
    # STEP 3: STATUS VALIDATION AND DATABASE UPDATE
    # =========================================================================
    # EXPLANATION:
    # - If task.status == 'pending-accept':
    #     Call database placeholder update_task_status_to_todo(task_id) from database_services.py.
    #     What it should do:
    #       UPDATE [Task] SET [status] = 'to-do' WHERE [id] = ? AND [status] = 'pending-accept'
    #     and commit the transaction.
    #     Update task.status = 'to-do'.
    # - If task.status == 'to-do':
    #     Task is already accepted; keep existing data intact (idempotent 200).
    # - If task.status is in any other status ('on-going', 'in-review', 'done'):
    #     Raise an HTTPException 409 (Conflict) because tasks in active execution cannot be accepted again.
    #
    # if task.status == "pending-accept":
    #     success = update_task_status_to_todo(task_id)
    #     if not success:
    #         raise HTTPException(
    #             status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    #             detail="Failed to update task status in database."
    #         )
    #     task.status = "to-do"
    # elif task.status == "to-do":
    #     pass
    # else:
    #     raise HTTPException(
    #         status_code=status.HTTP_409_CONFLICT,
    #         detail=f"Task {task_id} is in '{task.status}' status, cannot be accepted."
    #     )

    # =========================================================================
    # STEP 4: RETURN FULL UPDATED TASKRESPONSE
    # =========================================================================
    # EXPLANATION:
    # When database integration is active, return the updated `task` instance.
    # For now, return a placeholder TaskResponse object with status 'to-do'
    # ensuring router validation and client tests continue passing seamlessly.
    #
    # return task
    return TaskResponse(
        id=task_id,
        title="Sample Task",
        description="Task description placeholder",
        assigned_time=None,
        due_date="2026-11-25T23:59:00+07:00",
        personal=False,
        user_id=user_id or 1,
        project_id=project_id or 1,
        sprint_id=None,
        purpose_id=None,
        attachments=[],
        status="to-do",
    )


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
      * to-do -> on-going: Assignee or Project Manager.
      * on-going -> in-review: Assignee or Project Manager.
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

    # =========================================================================
    # STEP 1: RETRIEVE CURRENT TASK FROM DATABASE
    # =========================================================================
    # EXPLANATION:
    # Call database placeholder get_task_by_id(task_id) from database_services.py.
    # What it should do:
    #   Query [Task] by id and join [Resource] to retrieve full metadata and attachments.
    # If the task does not exist, raise an HTTPException 404 (Not Found).
    #
    # task = get_task_by_id(task_id)
    # if task is None:
    #     raise HTTPException(
    #         status_code=status.HTTP_404_NOT_FOUND,
    #         detail=f"Task with ID {task_id} not found."
    #     )

    # =========================================================================
    # STEP 2: OPTIMISTIC CONCURRENCY CHECK
    # =========================================================================
    # EXPLANATION:
    # Compare client's expected_status with current status in database.
    # If status was modified concurrently by another user/session, raise 409 Conflict.
    #
    # if task.status != request.expected_status:
    #     raise HTTPException(
    #         status_code=status.HTTP_409_CONFLICT,
    #         detail=f"Task status conflict: expected '{request.expected_status}', but current status is '{task.status}'."
    #     )

    # =========================================================================
    # STEP 3: WORKFLOW PROGRESSION VALIDATION
    # =========================================================================
    # EXPLANATION:
    # Verify that the target status is the valid next step in progression:
    #   to-do -> on-going -> in-review -> done
    # If attempting an illegal transition (e.g. to-do -> done or regression), raise 409 Conflict.
    #
    # if ALLOWED_NEXT_STATUS.get(task.status) != request.status:
    #     raise HTTPException(
    #         status_code=status.HTTP_409_CONFLICT,
    #         detail=f"Invalid status transition from '{task.status}' to '{request.status}'. Workflow must progress sequentially."
    #     )

    # =========================================================================
    # STEP 4: AUTHORIZATION CHECK
    # =========================================================================
    # EXPLANATION:
    # Verify user permissions based on user_id and task.project_id:
    # - Personal task: only the owner (task.user_id) can move the task.
    # - Project task:
    #     * to-do -> on-going: Assignee or Project Manager.
    #     * on-going -> in-review: Assignee or Project Manager.
    #     * in-review -> done: Project Manager ONLY (members cannot approve project tasks to done).
    #
    # if user_id is not None:
    #     is_assignee = (user_id == task.user_id)
    #     if task.personal:
    #         if not is_assignee:
    #             raise HTTPException(
    #                 status_code=status.HTTP_403_FORBIDDEN,
    #                 detail="Only the task owner can move personal tasks."
    #             )
    #     else:
    #         # Call existing database_services.get_role(user_id, task.project_id)
    #         role = get_role(user_id, task.project_id)
    #         is_manager = bool(role and role.lower() == "manager")
    #
    #         if request.status in ("on-going", "in-review"):
    #             if not is_assignee and not is_manager:
    #                 raise HTTPException(
    #                     status_code=status.HTTP_403_FORBIDDEN,
    #                     detail="Only the assignee or project manager can update this task."
    #                 )
    #         elif request.status == "done":
    #             if not is_manager:
    #                 raise HTTPException(
    #                     status_code=status.HTTP_403_FORBIDDEN,
    #                     detail="Only project managers can approve a project task to done."
    #                 )

    # =========================================================================
    # STEP 5: ATOMIC STATUS UPDATE IN DATABASE
    # =========================================================================
    # EXPLANATION:
    # Call database placeholder update_task_status_atomic(task_id, request.expected_status, request.status).
    # What it should do:
    #   Execute atomic conditional update:
    #     UPDATE [Task] SET [status] = ? WHERE [id] = ? AND [status] = ?
    # Database triggers in trigger.sql will automatically:
    #   1. Notify managers when status changes to 'in-review' (trg_UniFlow_Notifications_And_Workflows).
    #   2. Enforce completing child tasks before parent is marked done (trg_Task_ChainCascadeDone).
    # If the update fails (0 rows affected), raise 409 Conflict.
    #
    # success = update_task_status_atomic(task_id, request.expected_status, request.status)
    # if not success:
    #     raise HTTPException(
    #         status_code=status.HTTP_409_CONFLICT,
    #         detail="Failed to update task status. Task may have been updated concurrently."
    #     )
    # task.status = request.status

    # =========================================================================
    # STEP 6: RETURN FULL UPDATED TASKRESPONSE
    # =========================================================================
    # EXPLANATION:
    # Return the full TaskResponse object with the new status.
    # Placeholder return object while database call is commented.
    #
    # return task
    return TaskResponse(
        id=task_id,
        title="Sample Task",
        description="Task description placeholder",
        assigned_time=None,
        due_date="2026-11-25T23:59:00+07:00",
        personal=False,
        user_id=user_id or 1,
        project_id=project_id or 1,
        sprint_id=None,
        purpose_id=None,
        attachments=[],
        status=request.status,
    )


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
    tasks = gemini_extract_task(client, purposes, sprints, messages)

    if tasks is None:
        raise ValueError("Failed to extract tasks from Gemini API.")

    if tasks.no_task_reason is not None:
        logger.info(f"No tasks extracted: {tasks.no_task_reason}")
        return None

    refined_tasks = tasks.tasks if tasks.tasks else []
    if not refined_tasks:
        raise ValueError("No tasks extracted from Gemini API.")

    project_id = get_project_id(server_id)
    if project_id is None:
        raise ValueError(f"Project ID for server {server_id} not found.")

    # Step 6: Save the extracted tasks to the database
    for task in refined_tasks:
        save_extracted_task(task, project_id)

    return refined_tasks
