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
