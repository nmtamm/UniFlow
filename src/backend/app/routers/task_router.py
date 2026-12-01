from typing import Optional, List
from ..services.tasks.service import (
    auto_extract_task,
    accept_task_service,
    update_task_status_service,
    get_tasks as get_tasks_service,
)
from ..services.database_services import (
    get_project_id,
    get_extracted_tasks,
    add_task,
    get_extracted_task,
    delete_extracted_task,
    edit_extracted_task,
    delete_extracted_task_resource,
    get_task_by_id,
    get_project_tasks,
    update_task,
    update_assignment_feedback,
    get_assignment_feedback,
    reply_to_assignment_feedback,
)
from ..schemas.task import (
    ExtractedTaskResponse,
    TaskResponse,
    EditTaskRequest,
    TaskStatusUpdateRequest,
)
from ..schemas.assignment_feedback import (
    AssignmentFeedbackResponse,
    ReplyAssignmentFeedbackRequest,
)

from ..utils.config import GEMINI_API_KEYS

from fastapi import APIRouter, Depends, Request, HTTPException, Query, status
from google import genai
from dotenv import load_dotenv
from ..utils.auth_token import get_current_user_id

import logging
import os

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Task"])


@router.post(
    "/{user_id}/projects/{project_id}/extracted-tasks",
    summary="Request auto-extraction of tasks from messages",
)
async def request_auto_extract_task_router(user_id: int, project_id: int):
    # Run through each key in GEMINI_API_KEYS until a successful extraction occurs
    for index, api_key in enumerate(GEMINI_API_KEYS):
        try:
            logger.info(f"Attempting task extraction with GEMINI_API_KEY index {index}")
            result = await auto_extract_task(genai.Client(api_key=api_key), project_id)
            if result is not None:
                return {
                    "success": True,
                    "message": "Tasks extracted successfully.",
                }
            else:
                return {"success": False, "message": "No tasks extracted."}
        except Exception as e:
            logger.error(
                f"Error during task extraction with GEMINI_API_KEY index {index}: {e}"
            )
            continue  # Try the next API key
    # If all keys fail, raise an HTTPException
    return {
        "success": False,
        "message": "Failed to extract tasks with all available GEMINI_API_KEYS.",
    }


@router.get(
    "/{user_id}/projects/{project_id}/extracted-tasks",
    summary="Get extracted tasks for a project",
)
def get_auto_extract_task_router(user_id: int, project_id: int):
    try:
        result = get_extracted_tasks(project_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Server not found.")
        return result
    except Exception as e:
        logger.error(f"Error in get_auto_extract_task_router: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.post(
    "/{user_id}/projects/{project_id}/extracted-tasks/{task_id}/promote",
    summary="Promote an extracted task to a to-do task",
)
def promote_extracted_task_router(user_id: int, project_id: int, task_id: int):
    try:
        extracted_task = get_extracted_task(task_id)

        if extracted_task is None:
            raise HTTPException(status_code=404, detail="Extracted task not found.")

        task_add_success = add_task(extracted_task)
        if not task_add_success:
            raise HTTPException(
                status_code=500, detail="Failed to promote extracted task."
            )
        extracted_task_resource_delete_success = delete_extracted_task_resource(task_id)
        if not extracted_task_resource_delete_success:
            logger.info(
                "No resource found for the extracted task, proceeding to delete the task itself."
            )

        extracted_task_delete_success = delete_extracted_task(task_id)
        if not extracted_task_delete_success:
            raise HTTPException(
                status_code=500,
                detail="Failed to delete extracted task after promotion.",
            )

        return {"success": True, "message": "Extracted task promoted successfully."}

    except HTTPException:
        raise

    except Exception as e:
        logger.exception(f"Error in promote_extracted_task_router: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.post(
    "/{user_id}/projects/{project_id}/extracted-tasks/{task_id}",
    summary="Edit an extracted task",
)
def edit_extracted_task_router(
    user_id: int, project_id: int, task_id: int, task: ExtractedTaskResponse
):
    try:
        logger.info(
            f"Editing extracted task {task_id} for user {user_id} in project {project_id} with data: {task}"
        )
        success = edit_extracted_task(task)
        if not success:
            raise HTTPException(
                status_code=500, detail="Failed to edit extracted task."
            )
        return {"success": True, "message": "Extracted task edited successfully."}

    except Exception as e:
        logger.error(
            f"Error editing extracted task {task_id} for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to edit extracted task.")


@router.delete(
    "/{user_id}/projects/{project_id}/extracted-tasks/{task_id}",
    summary="Discard an extracted task",
)
def discard_extracted_task_router(user_id: int, project_id: int, task_id: int):
    try:
        resource_delete_success = delete_extracted_task_resource(task_id)
        if not resource_delete_success:
            logger.info(
                "No resource found for the extracted task, proceeding to delete the task itself."
            )

        task_delete_success = delete_extracted_task(task_id)
        if not task_delete_success:
            raise HTTPException(
                status_code=500, detail="Failed to discard extracted task."
            )

        return {"success": True, "message": "Extracted task discarded successfully."}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(
            f"Error discarding extracted task {task_id} for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to discard extracted task.")


@router.get(
    "/{user_id}/projects/{project_id}/tasks",
    response_model=List[TaskResponse],
    status_code=status.HTTP_200_OK,
    summary="Get tasks of a project",
)
def get_project_tasks_router(
    user_id: int,
    project_id: int,
    current_user_id: int = Depends(get_current_user_id),
):
    try:
        if user_id != current_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The user in the task URL must match the authenticated user.",
            )
        tasks = get_project_tasks(project_id) or []
        # Return empty list 200 OK if no tasks exist
        if not tasks:
            return []
        # Non-manager members can see tasks of other members in the project.
        # Personal tasks (personal=True) are strictly private to their owner (task.user_id == user_id).
        return [t for t in tasks if not t.personal or t.user_id == user_id]
    except HTTPException:
        raise
    except Exception as e:
        logger.error(
            f"Error in get_project_tasks_router for user {user_id}, project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.get(
    "/{user_id}/projects/{project_id}/tasks/{task_id}",
    response_model=TaskResponse,
    status_code=status.HTTP_200_OK,
    summary="Get a specific task of a project",
)
def get_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    current_user_id: int = Depends(get_current_user_id),
):
    try:
        if user_id != current_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The user in the task URL must match the authenticated user.",
            )
        tasks = get_project_tasks(project_id) or []
        for task in tasks:
            if task.id == task_id:
                # Personal tasks are only visible to their creator/owner
                if task.personal and task.user_id != user_id:
                    raise HTTPException(status_code=404, detail="Task not found.")
                return task
        raise HTTPException(status_code=404, detail="Task not found.")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in get_task_router for task {task_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}",
    summary="Edit a task of a project",
)
def edit_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    request: EditTaskRequest,
    current_user_id: int = Depends(get_current_user_id),
):
    try:
        logger.info(f"Editing task {task_id} for user {user_id} in project {project_id} with data: {request.task}")

        if user_id != current_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The user in the task URL must match the authenticated user.",
            )
        current_task = get_task_by_id(task_id)
        if (
            current_task is None
            or current_task.project_id != project_id
            or request.task.id != task_id
            or request.task.project_id != project_id
        ):
            raise HTTPException(status_code=404, detail="Task not found.")
        if request.task.status is None:
            raise HTTPException(status_code=400, detail="Task status is required.")
        if request.task.status != current_task.status:
            update_task_status_service(
                task_id=task_id,
                request=TaskStatusUpdateRequest(
                    expected_status=current_task.status,
                    status=request.task.status,
                    review=request.task.review,
                ),
                user_id=user_id,
                project_id=project_id,
            )
        elif request.task.review != current_task.review:
            raise HTTPException(
                status_code=409,
                detail="Review can only be changed when completing a task.",
            )

        logger.info(
            f"Editing task {task_id} for user {user_id} in project {project_id} with data: {request.task}"
        )
        if request.feedback:
            logger.info(
                f"Updating assignment feedback for task {task_id} with data: {request.feedback}"
            )
            assignment_feedback_update_success = update_assignment_feedback(
                request.feedback
            )
            if not assignment_feedback_update_success:
                raise HTTPException(
                    status_code=500, detail="Failed to update assignment feedback."
                )
        task_update_success = update_task(request.task)
        if not task_update_success:
            raise HTTPException(status_code=500, detail="Failed to update task.")
        return {"success": True, "message": "Task edited successfully."}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/accept",
    response_model=TaskResponse,
    status_code=status.HTTP_200_OK,
    summary="Accept a task (transition from pending-accept to to-do)",
)
def accept_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
):
    try:
        logger.info(f"User {user_id} accepting task {task_id} in project {project_id}")
        return accept_task_service(
            task_id=task_id, user_id=user_id, project_id=project_id
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Error in accept_task_router for task {task_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.post(
    "/tasks/{task_id}/accept",
    response_model=TaskResponse,
    status_code=status.HTTP_200_OK,
    summary="Accept a task (transition from pending-accept to to-do) [Deprecated legacy fallback]",
    include_in_schema=False,
)
def accept_task_legacy_fallback_router(
    task_id: int,
    user_id: Optional[int] = Query(None),
):
    return accept_task_service(task_id=task_id, user_id=user_id)


@router.patch(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/status",
    response_model=TaskResponse,
    status_code=status.HTTP_200_OK,
    summary="Update task status with optimistic locking",
)
def update_task_status_router(
    user_id: int,
    project_id: int,
    task_id: int,
    request: TaskStatusUpdateRequest,
    current_user_id: int = Depends(get_current_user_id),
):
    if user_id != current_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The user in the task URL must match the authenticated user.",
        )
    try:
        logger.info(
            f"User {user_id} updating status of task {task_id} in project {project_id}: "
            f"{request.expected_status} -> {request.status}"
        )
        return update_task_status_service(
            task_id=task_id,
            request=request,
            user_id=user_id,
            project_id=project_id,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Error in update_task_status_router for task {task_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.get(
    "/{user_id}/projects/{project_id}/feedbacks",
    summary="Get assignment feedbacks for a project",
)
def get_project_feedbacks_router(user_id: int, project_id: int):
    try:
        feedbacks = get_assignment_feedback()

        # Filter feedbacks for the specific project
        feedbacks = [f for f in feedbacks if f.project_id == project_id]
        return feedbacks
    except Exception as e:
        logger.error(
            f"Error retrieving feedbacks for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve feedbacks.")


@router.post(
    "/{user_id}/projects/{project_id}/feedbacks/{feedback_id}/reply",
    summary="Reply to assignment feedback for a task",
)
def reply_to_feedback_router(
    user_id: int,
    project_id: int,
    feedback_id: int,
    reply: ReplyAssignmentFeedbackRequest,
):
    try:
        logger.info(
            f"Replying to feedback {feedback_id} for user {user_id} and project {project_id} with data: {reply}"
        )
        success = reply_to_assignment_feedback(
            feedback_id, reply.manager_feedback, reply.status
        )
        if not success:
            raise HTTPException(
                status_code=500, detail="Failed to reply to assignment feedback."
            )
        return {"success": True, "message": "Replied to feedback successfully."}

    except Exception as e:
        logger.error(
            f"Error replying to feedback {feedback_id} for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to reply to feedback.")


@router.get("/tasks", summary="Get tasks for a messaging account and server")
def get_task(messaging_account_id: str, server_id: str, status=None):
    try:
        tasks = get_tasks_service(messaging_account_id, server_id, status)
        return tasks
    except Exception as e:
        logger.error(
            f"Error retrieving tasks for messaging_account_id {messaging_account_id} and server_id {server_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve tasks.")
