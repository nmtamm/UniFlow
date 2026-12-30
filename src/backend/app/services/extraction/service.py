"""Extraction workflows and persistence boundary."""

import asyncio
import logging

from typing import Any, Optional, Protocol

# Import all necessary schemas
from ...schemas.task import ExtractedTask, ExtractedTaskResponse, TaskResponse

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
