"""Extraction workflows and persistence boundary."""

import asyncio

from typing import Any, Optional, Protocol

from ...schemas.task import ExtractedTask, ExtractedTaskResponse, TaskResponse
from ...schemas.project import AutoServiceStatus

from ..database_services import DatabaseServices
from ..external_services import ExternalServices
from ..messaging.service import MessagingService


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
        return self.backend.get_extracted_tasks(project_id)

    def get_extracted_task(self, task_id: int) -> Optional[TaskResponse]:
        return self.backend.get_extracted_task(task_id)

    def delete_extracted_task_resource(self, task_id: int) -> bool:
        return self.backend.delete_extracted_task_resource(task_id)

    def delete_extracted_task(self, task_id: int) -> bool:
        return self.backend.delete_extracted_task(task_id)

    def edit_extracted_task(self, task: ExtractedTaskResponse) -> bool:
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
