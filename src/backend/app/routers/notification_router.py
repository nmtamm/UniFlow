import asyncio
import logging

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from typing import Annotated
from ..services.projects.service import ProjectService
from ..utils.auth_token import get_current_user_id
from ..services.notifications.sse_manager import notification_sse_manager
from ..services.projects.see_manager import summary_status_sse_manager
from ..schemas.project import AutoServiceStatus

router = APIRouter(tags=["Notifications"])
logger = logging.getLogger(__name__)

CurrentUserId = Annotated[int, Depends(get_current_user_id)]


@router.get("/{user_id}/projects/{project_id}/stream")
async def event_stream(user_id: int, project_id: int):

    notification_queue = await notification_sse_manager.connect(user_id)
    summary_queue = await summary_status_sse_manager.connect(user_id, project_id)

    async def event_generator():
        notification_task = None
        summary_task = None

        try:
            project = ProjectService().get_project(project_id)
            initial_status = (
                project.summarization_status
                if project and project.summarization_status
                else AutoServiceStatus.IDLE
            )
            status_value = (
                initial_status.value
                if hasattr(initial_status, "value")
                else str(initial_status)
            )
            yield f"event: summary_status\ndata: {status_value}\n\n"
            while True:

                notification_task = asyncio.create_task(notification_queue.get())

                summary_task = asyncio.create_task(summary_queue.get())

                done, pending = await asyncio.wait(
                    [notification_task, summary_task],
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
                        yield "event: notification\ndata: update\n\n"

                    elif task is summary_task:
                        data = task.result()

                        yield (f"event: summary_status\n" f"data: {data}\n\n")

        except asyncio.CancelledError:
            raise

        finally:
            for task in [notification_task, summary_task]:
                if task and not task.done():
                    task.cancel()

            await notification_sse_manager.disconnect(user_id, notification_queue)

            await summary_status_sse_manager.disconnect(
                user_id, project_id, summary_queue
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
