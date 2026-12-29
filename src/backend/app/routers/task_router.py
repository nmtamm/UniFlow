import logging
import os

from google import genai


from typing import Optional, List, Annotated, Union
from fastapi import (
    APIRouter,
    Depends,
    Request,
    Response,
    HTTPException,
    Query,
    status,
    UploadFile,
    Form,
    File,
    Response,
)
from fastapi.exceptions import RequestValidationError

# Starlette's own class: FastAPI's UploadFile is a subclass of it, so the instances a form
# actually yields would fail an isinstance check against the subclass.
from starlette.datastructures import UploadFile as FormFile
from pydantic import ValidationError
from dotenv import load_dotenv

# Import all necessary schemas
from ..schemas.task import (
    ExtractedTaskResponse,
    TaskResponse,
    EditTaskRequest,
    TaskStatusUpdateRequest,
    ExtractionStatusResponse,
    TaskUpdate,
    TaskCreate,
    ResourceCreate,
    TaskResource,
)
from ..schemas.project import AutoServiceStatus

# Import all necessary services
from ..services.organization.service import OrganizationService
from ..services.tasks.service import TaskService
from ..services.extraction.service import ExtractionService
from ..services.feedback.service import FeedbackService
from ..services.projects.service import ProjectService

# Import all necessary utilities
from ..utils.config import GEMINI_API_KEYS
from ..utils.auth_token import get_current_user_id
from .project_ai_run_routes import (
    get_project_runs,
    manual_ai_request,
    get_project_ai_caller,
    run_project_ai,
)
from ..services.ai.feature import project_byo_enabled

# Import all necessary error classes
from ..error.extraction import ExtractionError
from ..error.task import TaskError

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Task"])

CurrentUserId = Annotated[int, Depends(get_current_user_id)]


@router.post(
    "/{user_id}/projects/{project_id}/extracted-tasks",
    summary="Request auto-extraction of tasks from messages",
    response_model=ExtractionStatusResponse,
)
async def request_auto_extract_task_router(
    user_id: int,
    project_id: int,
    response: Response,
    caller_id: int | None = Depends(get_project_ai_caller),
    runs=Depends(get_project_runs),
):
    with manual_ai_request(user_id, project_id, "extract"):
        if not project_byo_enabled():
            return await legacy_extract_project(user_id, project_id, ExtractionService())
        return await run_project_ai(
            runs, response, project_id, "extract", user_id, caller_id
        )


async def legacy_extract_project(
    user_id: int,
    project_id: int,
    extraction_service: ExtractionService,
):
    # Get current summarization status
    project = await ProjectService().get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found."
        )

    # Check if LLM is enabled or not
    llm_enabled = await ProjectService().llm_call_enabled(project_id)
    if not llm_enabled:
        logger.info(
            "Extraction skipped for project %s due to LLM call restriction", project_id
        )
        return ExtractionStatusResponse(
            project_id=project_id,
            status=project.extraction_status,
            message="Extraction skipped due to LLM call restriction.",
        )

    extraction_status = (
        project.extraction_status
        if project.extraction_status
        else AutoServiceStatus.IDLE
    )

    if extraction_status == AutoServiceStatus.PROCESSING:
        return ExtractionStatusResponse(
            project_id=project_id,
            status=extraction_status,
            message="Extraction is already in progress.",
        )
    else:
        sprints = await OrganizationService().get_project_sprint_names(project_id)
        purposes = await OrganizationService().get_project_purpose_descriptions(
            project_id
        )

        for index, api_key in enumerate(GEMINI_API_KEYS):
            try:
                result = await ExtractionService().auto_extract_task(
                    genai.Client(
                        api_key=api_key,
                        http_options={
                            "timeout": 25000,
                            "retry_options": {"attempts": 1},
                        },
                    ),
                    project_id,
                    sprints=sprints,
                    purposes=purposes,
                )

                if result is not None:
                    project = await ProjectService().get_project(project_id)
                    if project is None:
                        raise HTTPException(
                            status_code=status.HTTP_404_NOT_FOUND,
                            detail=f"Project with ID {project_id} not found.",
                        )
                    return ExtractionStatusResponse(
                        project_id=project_id,
                        status=project.extraction_status,
                        message="Extraction completed successfully.",
                    )
            except Exception as e:
                logger.error(
                    f"Error during task extraction with GEMINI_API_KEY index {index}: {e}"
                )
                continue  # Try the next API key
        return ExtractionStatusResponse(
            project_id=project_id,
            status=AutoServiceStatus.FAILED,
            message="Extraction failed after trying all API keys.",
        )


@router.get(
    "/{user_id}/projects/{project_id}/extracted-tasks",
    summary="Get extracted tasks for a project",
)
async def get_auto_extract_task_router(
    user_id: int,
    project_id: int,
):
    try:
        result = await ExtractionService().get_extracted_tasks(project_id)
        if result is None:
            logger.error(f"No extracted tasks found for project {project_id}.")
            raise HTTPException(status_code=404, detail="Server not found.")
        return result
    except Exception as e:
        logger.error(f"Error in get_auto_extract_task_router: {e}")
        logger.exception(f"Stack trace: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.post(
    "/{user_id}/projects/{project_id}/extracted-tasks/{task_id}/promote",
    summary="Promote an extracted task to a to-do task",
)
async def promote_extracted_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    authenticated_user_id: CurrentUserId,
):
    if authenticated_user_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Authenticated user does not match path user_id.",
        )
    try:
        extracted_task = await ExtractionService().get_extracted_task(
            project_id, task_id
        )

        if extracted_task is None:
            raise HTTPException(status_code=404, detail="Extracted task not found.")

        # Convert extracted task to task before promoting
        task = TaskCreate(
            title=extracted_task.title,
            description=extracted_task.description,
            user_id=extracted_task.user_id,
            personal=False,
            resources=extracted_task.attachments,
            parent_task_id=None,
            sprint_id=extracted_task.sprint_id,
            purpose_id=extracted_task.purpose_id,
            due_date=extracted_task.due_date,
            is_rework=False,
        )
        task_add_success = await TaskService().create(
            project_id=project_id,
            request=task,
            files=[],
            actor_user_id=user_id,
        )
        if not task_add_success:
            raise HTTPException(
                status_code=500, detail="Failed to promote extracted task."
            )

        # Delete the extracted task after promotion
        extracted_task_delete_success = await ExtractionService().delete_extracted_task(
            task_id
        )
        if not extracted_task_delete_success:
            raise HTTPException(
                status_code=500,
                detail="Failed to delete extracted task after promotion.",
            )

        return {"success": True, "message": "Extracted task promoted successfully."}

    except HTTPException:
        raise

    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    except Exception as e:
        logger.exception(f"Error in promote_extracted_task_router: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


async def read_extracted_task_edit(
    request: Request,
) -> tuple[ExtractedTaskResponse, list[FormFile]]:
    """The edited candidate, from either a JSON body or a multipart form.

    Attaching a file needs multipart, so the edit route takes the same shape manual task
    creation does: the candidate as a JSON string in a ``task`` field, plus any number of
    ``files`` parts. A plain JSON body still works for a client that attaches no file, so
    nothing that spoke to this route before has to change.
    """
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        raw = form.get("task")
        if not isinstance(raw, str):
            raise RequestValidationError(
                [
                    {
                        "loc": ("body", "task"),
                        "msg": "The task field must carry the candidate as JSON.",
                        "type": "value_error.missing",
                    }
                ]
            )
        files = [item for item in form.getlist("files") if isinstance(item, FormFile)]
        payload = raw
    else:
        payload = await request.body()
        files = []

    try:
        return ExtractedTaskResponse.model_validate_json(payload), files
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc


# The body is read by hand, so it is described by hand too: without this the route would
# show up in /docs and in the generated client with no body at all.
EDIT_EXTRACTED_TASK_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            # Inlined rather than referenced: the route reads the body itself, so
            # ExtractedTaskResponse is no longer registered as a component schema.
            "application/json": {"schema": ExtractedTaskResponse.model_json_schema()},
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "properties": {
                        "task": {
                            "type": "string",
                            "description": "The candidate as a JSON object, serialised.",
                        },
                        "files": {
                            "type": "array",
                            "items": {"type": "string", "format": "binary"},
                            "description": "Files to upload and attach to the candidate.",
                        },
                    },
                    "required": ["task"],
                }
            },
        },
    }
}


@router.post(
    "/{user_id}/projects/{project_id}/extracted-tasks/{task_id}",
    summary="Edit an extracted task",
    openapi_extra=EDIT_EXTRACTED_TASK_BODY,
)
async def edit_extracted_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    request: Request,
    authenticated_user_id: CurrentUserId,
):
    if authenticated_user_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Authenticated user does not match path user_id.",
        )
    task, files = await read_extracted_task_edit(request)
    try:
        success = await ExtractionService().edit_extracted_task(task, files=files)
        if not success:
            raise HTTPException(
                status_code=500, detail="Failed to edit extracted task."
            )
        return {"success": True, "message": "Extracted task edited successfully."}

    except ExtractionError as exc:
        # A storage or database integration failure keeps its own status, so a failed
        # upload reads as 502 rather than a generic 500.
        logger.error(
            f"Error editing extracted task {task_id} for user {user_id} in project {project_id}: {exc.detail}"
        )
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.error(
            f"Error editing extracted task {task_id} for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to edit extracted task.")


@router.delete(
    "/{user_id}/projects/{project_id}/extracted-tasks/{task_id}",
    summary="Discard an extracted task",
)
async def discard_extracted_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    authenticated_user_id: CurrentUserId,
):
    if authenticated_user_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Authenticated user does not match path user_id.",
        )
    try:
        task_delete_success = await ExtractionService().delete_extracted_task(task_id)
        if not task_delete_success:
            raise HTTPException(
                status_code=500, detail="Failed to discard extracted task."
            )

        return {"success": True, "message": "Extracted task discarded successfully."}
    except HTTPException:
        raise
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
async def get_project_tasks_router(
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
        tasks = await TaskService().get_project_tasks(project_id) or []
        # Return empty list 200 OK if no tasks exist
        if tasks is None:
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
async def get_task_router(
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
        tasks = await TaskService().get_project_tasks(project_id) or []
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
async def edit_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    request: EditTaskRequest,
    current_user_id: int = Depends(get_current_user_id),
):
    try:
        if user_id != current_user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The user in the task URL must match the authenticated user.",
            )
        current_task = await TaskService().get_task_by_id(project_id, task_id)
        if (
            current_task is None
            or current_task.project_id != project_id
            or request.task.id != task_id
            or request.task.project_id != project_id
        ):
            raise HTTPException(status_code=404, detail="Task not found.")
        if request.task.status is None:
            raise HTTPException(status_code=400, detail="Task status is required.")

        if request.feedback:
            assignment_feedback_update_success = (
                await FeedbackService().update_assignment_feedback(request.feedback)
            )
            if not assignment_feedback_update_success:
                raise HTTPException(
                    status_code=500, detail="Failed to update assignment feedback."
                )
        task_update_success = await TaskService().update(
            task_id=task_id,
            request=request.task,
            user_id=user_id,
            project_id=project_id,
        )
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
async def accept_task_router(
    user_id: int,
    project_id: int,
    task_id: int,
    current_user_id: int = Depends(get_current_user_id),
):
    if user_id != current_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The user in the task URL must match the authenticated user.",
        )
    try:
        return await TaskService().accept_task_service(
            task_id=task_id, user_id=user_id, project_id=project_id
        )
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Error in accept_task_router for task {task_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.patch(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/status",
    response_model=TaskResponse,
    status_code=status.HTTP_200_OK,
    summary="Update task status with optimistic locking",
)
async def update_task_status_router(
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
        return await TaskService().update_task_status_service(
            task_id=task_id,
            request=request,
            user_id=user_id,
            project_id=project_id,
        )
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.exception(f"Error in update_task_status_router for task {task_id}: {e}")
        raise HTTPException(status_code=500, detail="Internal Server Error")


@router.get("/tasks", summary="Get tasks for a messaging account and server")
async def get_task(messaging_account_id: str, server_id: str, status=None):
    try:
        tasks = await TaskService().get_tasks(messaging_account_id, server_id, status)
        return tasks
    except Exception as e:
        logger.error(
            f"Error retrieving tasks for messaging_account_id {messaging_account_id} and server_id {server_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve tasks.")


@router.post(
    "/{user_id}/projects/{project_id}/tasks",
    response_model=TaskResponse,
    summary="Create a manual task for a user in a project",
)
async def create_manual_task(
    project_id: int,
    user_id: int,
    task: str = Form(...),
    files: Annotated[list[UploadFile] | None, File()] = None,
    current_user_id: int = Depends(get_current_user_id),
):
    if user_id != current_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The user in the task URL must match the authenticated user.",
        )
    try:
        task_data = TaskCreate.model_validate_json(task)
        logger.info("Task data received for creation: %s", task_data)
    except ValidationError as exc:
        logger.error(f"Validation error while parsing task JSON: {exc.errors()}")
        logger.exception("Stack trace:", exc_info=exc)
        raise RequestValidationError(exc.errors()) from exc
    try:
        return await TaskService().create(
            project_id=project_id,
            actor_user_id=user_id,
            request=task_data,
            files=files or [],
        )
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except Exception as e:
        logger.error(
            f"Error creating manual task for user {user_id} in project {project_id}: {e}"
        )
        logger.exception("Stack trace:", exc_info=e)
        raise HTTPException(status_code=500, detail="Failed to create manual task.")


@router.patch(
    "/{user_id}/projects/{project_id}/tasks/{task_id}",
    response_model=TaskResponse,
    summary="Update a task's metadata",
)
async def update_task_metadata(
    task_id: int,
    user_id: int,
    request: TaskUpdate,
    actor_user_id: CurrentUserId,
    project_id: int,
):
    """Update an owner's personal task or a Manager's editable project task."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    try:
        return await TaskService().update(task_id, request, user_id, project_id)
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources",
    response_model=list[TaskResource],
    summary="List a task's resource links",
)
async def list_task_resources(
    task_id: int,
    user_id: int,
    actor_user_id: CurrentUserId,
    project_id: int,
):
    """List a task's resource links, each with the id required to remove it."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    try:
        return await TaskService().list_resources(task_id, user_id, project_id)
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


async def read_resource_create(
    request: Request,
) -> tuple[ResourceCreate | None, list[FormFile]]:
    """A pasted link from a JSON body, or files from a multipart form.

    One route, because both do the same thing to the same list, and because a file cannot
    arrive as a link: its stored value is an object key only the server can mint. A JSON
    body still means a link, so nothing that spoke to this route before has to change.
    """
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        files = [item for item in form.getlist("files") if isinstance(item, FormFile)]
        if not files:
            raise RequestValidationError(
                [
                    {
                        "loc": ("body", "files"),
                        "msg": "Attach at least one file.",
                        "type": "value_error.missing",
                    }
                ]
            )
        return None, files

    try:
        return ResourceCreate.model_validate_json(await request.body()), []
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc


# The body is read by hand, so it is described by hand too: without this the route would
# show up in /docs and in the generated client with no body at all.
ADD_RESOURCE_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            "application/json": {"schema": ResourceCreate.model_json_schema()},
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "properties": {
                        "files": {
                            "type": "array",
                            "items": {"type": "string", "format": "binary"},
                            "description": "Files to upload and attach to the task.",
                        },
                    },
                    "required": ["files"],
                }
            },
        },
    }
}


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources",
    response_model=Union[TaskResource, list[TaskResource]],
    status_code=status.HTTP_201_CREATED,
    openapi_extra=ADD_RESOURCE_BODY,
    summary="Attach a resource link or upload files to a task",
)
async def add_task_resource(
    task_id: int,
    user_id: int,
    request: Request,
    actor_user_id: CurrentUserId,
    project_id: int,
):
    """Attach a resource link, or upload files and attach each one."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    link, files = await read_resource_create(request)
    try:
        if files:
            return await TaskService().add_resource_files(
                task_id, files, user_id, project_id
            )
        return await TaskService().add_resource(task_id, link, user_id, project_id)
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.delete(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/resources/{resource_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a task's resource",
)
async def remove_task_resource(
    task_id: int,
    resource_id: int,
    user_id: int,
    actor_user_id: CurrentUserId,
    project_id: int,
):
    """Remove a task's resource association without deleting an underlying file."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    try:
        await TaskService().remove_resource(task_id, resource_id, user_id, project_id)
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{user_id}/projects/{project_id}/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an owner's personal task or a Manager's pending project task",
)
async def delete_pending_task(
    user_id: int,
    project_id: int,
    task_id: int,
    actor_user_id: CurrentUserId,
):
    """Delete an owner's personal task or a Manager's pending project task."""
    if user_id != actor_user_id:
        raise HTTPException(403, "user_id must match the authenticated user.")
    try:
        await TaskService().delete_task(user_id, project_id, task_id)
    except TaskError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
