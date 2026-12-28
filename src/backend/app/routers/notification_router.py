import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from typing import Annotated

# Import all necessary services
from ..services.projects.service import ProjectService
from ..services.notifications.service import NotificationService

# Import necessary schemas
from ..schemas.project import AutoServiceStatus

# Import utility functions
from ..utils.auth_token import get_current_user_id, get_verified_user_id

# Import necessary SSE managers
from ..services.notifications.sse_manager import notification_sse_manager
from ..services.projects.see_manager import (
    summary_status_sse_manager,
    extraction_status_sse_manager,
    reminder_sse_manager,
)
from ..services.tasks.sse_manager import task_sse_manager

router = APIRouter(tags=["Notifications"])
logger = logging.getLogger(__name__)

CurrentUserId = Annotated[int, Depends(get_current_user_id)]


@router.get(
    "/{user_id}/projects/{project_id}/stream",
    summary="Stream notifications, summary status, extraction status, reminders, and tasks for a user in a project",
)
async def event_stream(user_id: int, project_id: int):

    notification_queue = await notification_sse_manager.connect(user_id=user_id)
    summary_queue = await summary_status_sse_manager.connect(
        user_id=user_id, project_id=project_id
    )
    extraction_queue = await extraction_status_sse_manager.connect(
        user_id=user_id, project_id=project_id
    )
    reminder_queue = await reminder_sse_manager.connect(user_id=user_id)
    task_queue = await task_sse_manager.connect(user_id=user_id)

    async def event_generator():
        notification_task = None
        summary_task = None
        extraction_task = None
        reminder_task = None
        task_task = None
        try:
            project = await ProjectService().get_project(project_id)
            summary_initial_status = (
                project.summarization_status
                if project and project.summarization_status
                else AutoServiceStatus.IDLE
            )
            status_value = (
                summary_initial_status.value
                if hasattr(summary_initial_status, "value")
                else str(summary_initial_status)
            )
            yield f"event: summary_status\ndata: {status_value}\n\n"

            extraction_initial_status = (
                project.extraction_status
                if project and project.extraction_status
                else AutoServiceStatus.IDLE
            )
            extraction_status_value = (
                extraction_initial_status.value
                if hasattr(extraction_initial_status, "value")
                else str(extraction_initial_status)
            )
            yield f"event: extraction_status\ndata: {extraction_status_value}\n\n"

            while True:

                notification_task = asyncio.create_task(notification_queue.get())

                summary_task = asyncio.create_task(summary_queue.get())

                extraction_task = asyncio.create_task(extraction_queue.get())

                reminder_task = asyncio.create_task(reminder_queue.get())

                task_task = asyncio.create_task(task_queue.get())

                done, pending = await asyncio.wait(
                    [
                        notification_task,
                        summary_task,
                        extraction_task,
                        reminder_task,
                        task_task,
                    ],
                    timeout=5,
                    return_when=asyncio.FIRST_COMPLETED,
                )

                # Cancel unfinished tasks
                for task in pending:
                    task.cancel()

                await asyncio.gather(*pending, return_exceptions=True)

                if not done:
                    yield ": keep-alive\n\n"
                    continue

                for task in done:

                    if task is notification_task:
                        yield "event: notification\ndata: notification\n\n"

                    elif task is summary_task:
                        data = task.result()

                        yield (f"event: summary_status\n" f"data: {data}\n\n")

                    elif task is extraction_task:
                        data = task.result()

                        yield (f"event: extraction_status\n" f"data: {data}\n\n")

                    elif task is reminder_task:
                        data = task.result()

                        yield "event: reminder\ndata: reminder\n\n"

                    elif task is task_task:
                        data = task.result()

                        yield (f"event: task\n" f"data: {data}\n\n")
        except asyncio.CancelledError:
            raise

        finally:
            for task in [
                notification_task,
                summary_task,
                extraction_task,
                reminder_task,
                task_task,
            ]:
                if task and not task.done():
                    task.cancel()

            await notification_sse_manager.disconnect(user_id, notification_queue)

            await summary_status_sse_manager.disconnect(
                user_id, project_id, summary_queue
            )

            await extraction_status_sse_manager.disconnect(
                user_id, project_id, extraction_queue
            )

            await reminder_sse_manager.disconnect(user_id, reminder_queue)

            await task_sse_manager.disconnect(user_id, task_queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/{user_id}/projects/{project_id}/notifications/mark-all-read",
    summary="Mark all notifications as read for a user in a project",
)
async def mark_all_notifications_read_router(
    user_id: int,
    project_id: int,
    current_user_id: CurrentUserId,
):
    if user_id != current_user_id:
        raise HTTPException(403, "You can only update your own notifications.")
    try:
        success = await NotificationService().mark_all_notifications_read(
            user_id, project_id
        )
        if not success:
            raise HTTPException(
                status_code=404,
                detail=f"No notifications found for user {user_id} in project {project_id}.",
            )
        return {"success": True, "message": "All notifications marked as read."}
    except Exception as e:
        logger.error(
            f"Error marking all notifications as read for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to mark all notifications as read."
        )


@router.post(
    "/{user_id}/projects/{project_id}/notifications/{notification_id}/mark-read",
    summary="Mark one notification as read",
)
async def mark_notification_read_router(
    user_id: int,
    project_id: int,
    notification_id: int,
    current_user_id: int = Depends(get_current_user_id),
):
    if user_id != current_user_id:
        raise HTTPException(
            status_code=403, detail="You can only update your own notifications."
        )
    try:
        found = await NotificationService().mark_notification_read(
            current_user_id, project_id, notification_id
        )
    except Exception as exc:
        logger.exception("Failed to mark notification %s as read", notification_id)
        raise HTTPException(
            status_code=500, detail="Failed to mark notification as read."
        ) from exc
    if not found:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"success": True}


@router.get("/{user_id}/notifications", summary="Get notifications for a user")
async def get_notifications_router(user_id: int, caller: Annotated[int, Depends(get_verified_user_id)]):
    if user_id != caller:
        raise HTTPException(403, "You can only read your own notifications.")
    try:
        result = await NotificationService().get_notifications(user_id)
        if result is None:
            raise HTTPException(status_code=404, detail="User not found.")
        return {"success": True, "notifications": result}
    except Exception as e:
        logger.error(f"Error retrieving notifications for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve notifications.")
