"""Extraction workflows and persistence boundary."""

from typing import Any, Optional, Protocol

from ...schemas.task import ExtractedTask, ExtractedTaskResponse, TaskResponse

from .repository import ExtractionRepository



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
        self.backend = backend if backend is not None else ExtractionRepository()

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
        import asyncio

        from ..projects.service import ProjectService
        from ..ai.gemini import GeminiService
        from ..messaging.service import MessagingService

        project_service = ProjectService()
        gemini_service = GeminiService()
        messaging_service = MessagingService()
        platform = project_service.get_server_platform(project_id)
        if platform is None:
            raise ValueError(f"Server with ID {project_id} not found.")

        server_id = project_service.get_server_id(project_id)
        if platform == "Discord":
            messages = await messaging_service.get_discord_messages(server_id)
        elif platform == "Telegram":
            messages = messaging_service.get_telegram_messages(server_id)
        else:
            raise ValueError(f"Unsupported messaging platform: {platform}")

        sprints = project_service.get_project_sprint_names(project_id)
        purposes = project_service.get_project_purpose_descriptions(project_id)
        batch_size = 200
        total_tasks = []
        for start in range(0, len(messages), batch_size):
            batch_messages = messages[start : start + batch_size]
            tasks = await asyncio.to_thread(
                gemini_service.extract_task, client, purposes, sprints, batch_messages
            )
            if tasks is None or tasks.no_task_reason is not None:
                continue
            refined_tasks = tasks.tasks or []
            if not refined_tasks:
                continue
            for task in refined_tasks:
                self.backend.save_extracted_task(task, project_id)
            total_tasks.extend(refined_tasks)

        self.backend.update_latest_extraction_time(server_id)
        return total_tasks
