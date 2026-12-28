import asyncio

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, ContextManager, Optional, Protocol, TypedDict

# Import necessary schemas
from ...schemas.summary import (
    SummaryResponse,
    SummaryCheckpointResponse,
    ProjectSummary,
)
from ...schemas.project import AutoServiceStatus
from ...error.summary import SummaryError

# Import necessary services
from ..messaging.service import MessagingService
from ..external_services import ExternalServices

# Import necessary repositories
from ..database_services import DatabaseServices


class SummaryMessage(TypedDict):
    id: str
    content: str
    timestamp: str


@dataclass
class GeneratedSummary:
    text: str
    model: str
    tokens_used: int = 0


class SummaryMessageSource(Protocol):
    def fetch(self, conn, project, until: datetime, limit: int) -> list[SummaryMessage]:
        """Return messages strictly after the project's checkpoint and up to until."""
        ...


class SummaryGenerator(Protocol):
    def generate(
        self, previous: Optional[str], messages: list[SummaryMessage], depth: str
    ) -> GeneratedSummary: ...


class SummaryBackend(Protocol):
    """Persistence operations used by SummaryService."""

    def connection(self) -> ContextManager[Any]: ...

    def locked(self, conn: Any, project_id: int) -> ContextManager[None]: ...

    def save(self, project_id: int, summary: str) -> None: ...

    def get_project_summaries(self, project_id: int) -> list[ProjectSummary]: ...


# In-memory stores for background jobs and project settings across requests
_job_status: dict[int, dict] = {}
_project_settings: dict[int, dict] = {}


class SummaryService:
    def __init__(
        self,
        backend: Optional[SummaryBackend] = None,
        clock=None,
    ):
        self.database_services = DatabaseServices()
        self.backend: SummaryBackend = (
            backend if backend is not None else self.database_services.summaries
        )
        self.external_services = ExternalServices()
        self.clock = clock or (lambda: datetime.now(timezone.utc))

    async def get(self, project_id):
        return await asyncio.to_thread(self.backend.get_project_summaries, project_id)

    async def get_checkpoints(self, project_id: int):
        # Step 1: Get all project summaries from the database
        summaries = await self.get(project_id)

        # Step 2: Get checkpoints from the summaries
        checkpoints = [
            SummaryCheckpointResponse(
                id=summary.id,
                project_id=summary.project_id,
                checkpoint=summary.checkpoint,
                summary=summary.summary,
                is_latest=(summary.checkpoint == summaries[-1].checkpoint),
            )
            for summary in summaries
        ]

        return checkpoints

    async def get_status(self, project_id: int):
        project = await asyncio.to_thread(
            self.database_services.projects.get_project, project_id
        )
        if project is None:
            raise SummaryError(404, f"Project with ID {project_id} not found.")
        return project.summarization_status

    async def summarize(self, client, project_id):
        # Get project
        project = await asyncio.to_thread(
            self.database_services.projects.get_project, project_id
        )
        if project is None:
            raise ValueError(f"Project with ID {project_id} not found.")

        with self.backend.connection() as conn:
            with self.backend.locked(conn, project_id):
                # Update the project summarization status to "processing"
                await asyncio.to_thread(
                    self.database_services.projects.update_project_summarization_status,
                    project_id,
                    AutoServiceStatus.PROCESSING,
                )
                try:
                    # Step 1: Get project platform
                    platform = project.platform

                    if platform is None:
                        raise ValueError(f"Server with ID {project_id} not found.")

                    server_id = project.server_id
                    latestTimestamp = project.latest_summarization_time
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

                    batch_size = project.max_messages_per_llm_run
                    total_summaries = []
                    for start in range(0, len(messages), batch_size):
                        batch_messages = messages[start : start + batch_size]
                        summary = await asyncio.to_thread(
                            self.external_services.gemini.summarize,
                            client,
                            batch_messages,
                            None,  # previous summary
                        )
                        if summary is None:
                            continue

                        await asyncio.to_thread(
                            self.backend.save, project_id, summary.text
                        )

                        # Extend the total summaries list
                        total_summaries.append(summary)

                    # Update the latest summarization time for the project
                    await asyncio.to_thread(
                        self.database_services.projects.update_latest_summarization_time,
                        server_id,
                    )

                    # Update the project summarization status to "completed"
                    await asyncio.to_thread(
                        self.database_services.projects.update_project_summarization_status,
                        project_id,
                        AutoServiceStatus.COMPLETED,
                    )
                    return total_summaries
                except Exception:
                    await asyncio.to_thread(
                        self.database_services.projects.update_project_summarization_status,
                        project_id,
                        AutoServiceStatus.FAILED,
                    )
                    raise
