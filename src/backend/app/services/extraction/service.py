"""Extraction workflows and persistence boundary."""

import asyncio

from typing import Any, Optional, Protocol

from ...schemas.task import ExtractedTask, ExtractedTaskResponse, TaskResponse
from ...schemas.project import AutoServiceStatus

from ..database_services import DatabaseServices
from ..external_services import ExternalServices
from ..messaging.service import MessagingService
from .attachments import (
    display_attachment,
    merge_attachments,
    restore_attachment_key,
    upload_attachments,
)
from .repository import ExtractionError


class ExtractionBackend(Protocol):
    """Persistence operations required by extraction use cases."""

    def save_extracted_task(self, task: ExtractedTask, project_id: int) -> None: ...

    def update_latest_extraction_time(self, server_id: str) -> None: ...

    def get_extracted_tasks(
        self, project_id: int
    ) -> Optional[list[dict[str, Any]]]: ...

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

    def get_extracted_tasks(self, project_id: int) -> Optional[list[dict[str, Any]]]:
        """Every candidate of a project, with its attachments ready to open.

        An uploaded file is stored as a Backblaze object key, so it is signed here the
        same way a manual task's resources are in ManualTaskService.list_resources. A
        link someone pasted is already a URL and passes through untouched.
        """
        tasks = self.backend.get_extracted_tasks(project_id)
        if not tasks:
            return tasks
        for task in tasks:
            task["attachments"] = [
                display_attachment(value, self.presign_attachment)
                for value in task.get("attachments") or []
            ]
        return tasks

    def get_extracted_task(self, task_id: int) -> Optional[TaskResponse]:
        """One candidate with its attachments exactly as stored.

        Deliberately unsigned: this is what promotion copies into the task's own
        resources, and a presigned URL expires while an object key does not.
        """
        return self.backend.get_extracted_task(task_id)

    def presign_attachment(self, object_key: str) -> str:
        return self.external_services.backblaze.get_backblaze_url(object_key)

    def delete_extracted_task_resource(self, task_id: int) -> bool:
        return self.backend.delete_extracted_task_resource(task_id)

    def delete_extracted_task(self, task_id: int) -> bool:
        return self.backend.delete_extracted_task(task_id)

    def edit_extracted_task(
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
        return self.backend.edit_extracted_task(task)

    async def auto_extract_task(self, client, project_id: int):
        """Run the legacy auto-extraction workflow through the shared extraction pipeline."""
        # Get project
        project = self.database_services.projects.get_project(project_id)
        if project is None:
            raise ValueError(f"Project with ID {project_id} not found.")

        # Update the project extraction status to "processing"
        self.database_services.projects.update_project_extraction_status(
            project_id=project_id, status=AutoServiceStatus.PROCESSING
        )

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
            messages = MessagingService().get_telegram_messages(
                server_id, latestTimestamp
            )
        else:
            raise ValueError(f"Unsupported messaging platform: {platform}")

        sprints = self.database_services.projects.get_project_sprint_names(project_id)
        purposes = self.database_services.projects.get_project_purpose_descriptions(
            project_id
        )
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
                self.backend.save_extracted_task(task, project_id)
            total_tasks.extend(refined_tasks)

        # Update latest extraction time after processing all messages
        self.database_services.projects.update_latest_extraction_time(server_id)

        # Update the project extraction status to "completed"
        self.database_services.projects.update_project_extraction_status(
            project_id=project_id, status=AutoServiceStatus.COMPLETED
        )
        return total_tasks
