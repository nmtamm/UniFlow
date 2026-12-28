"""Extraction workflows and persistence boundary."""

import asyncio
import logging

from typing import Any, Optional, Protocol

# Import all necessary schemas
from ...schemas.task import ExtractedTask, ExtractedTaskResponse, TaskResponse
from ...schemas.project import AutoServiceStatus

# Import all necessary services
from ..messaging.service import MessagingService

# Import all necessary repositories
from ..database_services import DatabaseServices
from ..external_services import ExternalServices

from .attachments import (
    display_attachment,
    merge_attachments,
    restore_attachment_key,
    upload_attachments,
)

# Import all necessary error classes
from ...error.extraction import ExtractionError

logger = logging.getLogger(__name__)


class ExtractionBackend(Protocol):
    """Persistence operations required by extraction use cases."""

    def save_extracted_task(self, task: ExtractedTask, project_id: int) -> None: ...

    def update_latest_extraction_time(self, server_id: str) -> None: ...

    def get_extracted_tasks(self, project_id: int) -> Optional[list[TaskResponse]]: ...

    def get_extracted_task(self, task_id: int) -> Optional[TaskResponse]: ...

    def delete_extracted_task_resource(self, task_id: int) -> bool: ...

    def delete_extracted_task(self, task_id: int) -> bool: ...

    def edit_extracted_task(self, task: ExtractedTaskResponse) -> bool: ...


class ExtractionService:
    def __init__(self, backend: Optional[ExtractionBackend] = None):
        self.database_services = DatabaseServices()
        self.backend = (
            backend if backend is not None else self.database_services.extraction
        )
        self.external_services = ExternalServices()

    async def get_extracted_tasks(
        self, project_id: int
    ) -> Optional[list[ExtractedTaskResponse]]:

        tasks = await asyncio.to_thread(self.backend.get_extracted_tasks, project_id)

        if not tasks:
            return tasks

        for task in tasks:
            task.attachments = [
                display_attachment(value, self.presign_attachment)
                for value in task.attachments or []
            ]

        return tasks

    async def get_extracted_task(
        self, project_id: int, task_id: int
    ) -> Optional[ExtractedTaskResponse]:

        tasks = await asyncio.to_thread(self.backend.get_extracted_tasks, project_id)

        if tasks is None:
            return None

        for task in tasks:
            if task_id == task.id:
                return task

        return None

    def presign_attachment(self, object_key: str) -> str:
        return self.external_services.backblaze.get_backblaze_url(object_key)

    async def delete_extracted_task(self, task_id: int) -> bool:
        delete_resource_success = await asyncio.to_thread(
            self.backend.delete_extracted_task_resource, task_id
        )
        if not delete_resource_success:
            logger.warning(
                f"Failed to delete resources for extracted task with ID {task_id}."
            )

        delete_success = await asyncio.to_thread(
            self.backend.delete_extracted_task, task_id
        )
        if not delete_success:
            raise ExtractionError(
                500, f"Failed to delete extracted task with ID {task_id}."
            )
        return delete_success

    async def edit_extracted_task(
        self, task: ExtractedTaskResponse, files: Optional[list] = None
    ) -> bool:
        """Save a candidate, uploading any newly attached files first.

        The route replaces the candidate's whole attachment list, so the list that
        arrives is the list that is kept — minus the signing the read path added, plus
        the keys of the files sent with this request. Uploading before the write means a
        storage failure leaves the candidate untouched rather than half-saved.

        No read of the candidate is needed to undo that signing: a presigned URL carries
        its own object key in its path. See ``attachments.restore_attachment_key``.
        """
        kept = [restore_attachment_key(value) for value in task.attachments or []]
        uploaded = upload_attachments(
            files,
            self.external_services.backblaze.upload_stream_to_backblaze,
            lambda filename, exc: ExtractionError(
                502, f"Failed to upload file '{filename}' to storage."
            ),
        )
        task.attachments = merge_attachments(kept, uploaded)
        return await asyncio.to_thread(self.backend.edit_extracted_task, task)

    async def auto_extract_task(
        self,
        client,
        project_id: int,
        sprints: Optional[list[str]],
        purposes: Optional[list[str]],
    ):
        """Run the legacy auto-extraction workflow through the shared extraction pipeline."""
        # Get project
        project = await asyncio.to_thread(
            self.database_services.projects.get_project, project_id
        )
        if project is None:
            raise ValueError(f"Project with ID {project_id} not found.")

        # Update the project extraction status to "processing"
        await asyncio.to_thread(
            self.database_services.projects.update_project_extraction_status,
            project_id=project_id,
            status=AutoServiceStatus.PROCESSING,
        )

        try:
            return await self._extract_batches(client, project, project_id, sprints, purposes)
        except (Exception, asyncio.CancelledError):
            await asyncio.to_thread(
                self.database_services.projects.update_project_extraction_status,
                project_id=project_id,
                status=AutoServiceStatus.FAILED,
            )
            raise

    async def _extract_batches(self, client, project, project_id, sprints, purposes):
        platform = project.platform

        if platform is None:
            raise ValueError(f"Server with ID {project_id} not found.")

        latestTimestamp = project.latest_extraction_time

        server_id = project.server_id
        if platform == "Discord":
            messages = await MessagingService().get_discord_messages(
                server_id, latestTimestamp
            )
        elif platform == "Telegram":
            messages = await MessagingService().get_telegram_messages(
                server_id, latestTimestamp
            )
        else:
            raise ValueError(f"Unsupported messaging platform: {platform}")

        purposes = purposes or []
        sprints = sprints or []
        batch_size = project.max_messages_per_llm_run
        total_tasks = []
        for start in range(0, len(messages), batch_size):
            batch_messages = messages[start : start + batch_size]
            tasks = await asyncio.to_thread(
                self.external_services.gemini.extract_task,
                client,
                purposes,
                sprints,
                batch_messages,
            )
            if tasks is None or tasks.no_task_reason is not None:
                continue
            refined_tasks = tasks.tasks or []
            if not refined_tasks:
                continue
            for task in refined_tasks:
                await asyncio.to_thread(
                    self.backend.save_extracted_task, task, project_id
                )
            total_tasks.extend(refined_tasks)

        # Update latest extraction time after processing all messages
        await asyncio.to_thread(
            self.database_services.projects.update_latest_extraction_time, server_id
        )

        # Update the project extraction status to "completed"
        await asyncio.to_thread(
            self.database_services.projects.update_project_extraction_status,
            project_id=project_id,
            status=AutoServiceStatus.COMPLETED,
        )
        return total_tasks
