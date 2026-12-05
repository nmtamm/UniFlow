"""Incremental summary use case. Failed attempts never change the checkpoint."""

import math
import os
import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, ContextManager, Optional, Protocol, TypedDict

from ...schemas.summary import SummaryResponse, SummaryCheckpointResponse
from .repository import ProjectSummary, SummaryError, SummaryRepository, utc
from ..database_services import DatabaseServices
from ..messaging.service import MessagingService
from ..external_services import ExternalServices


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

    def get_project(self, conn: Any, project_id: int) -> ProjectSummary: ...

    def get_checkpoints(self, conn: Any, project_id: int) -> list[dict[str, Any]]: ...

    def save(
        self, conn: Any, project_id: int, summary: str, checkpoint: datetime
    ) -> None: ...

    def save_min_time(
        self, conn: Any, project_id: int, min_time_minutes: int
    ) -> None: ...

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

    def get(self, project_id):
        return self.backend.get_project_summaries(project_id)

    def get_checkpoints(self, project_id: int):
        # Step 1: Get all project summaries from the database
        summaries = self.get(project_id)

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

    def get_status(self, project_id: int):
        # with self.backend.connection() as conn:
        #     self.backend.get_project(conn, project_id)
        return _job_status.get(
            project_id,
            {
                "project_id": project_id,
                "status": "idle",
                "reason": None,
                "latest_checkpoint_id": None,
                "message": None,
                "updated_at": datetime.now(timezone.utc),
            },
        )

    # def get_settings(self, project_id: int):
    #     with self.backend.connection() as conn:
    #         project = self.backend.get_project(conn, project_id)
    #     mem = _project_settings.get(project_id, {})
    #     db_min_time = (
    #         project.auto_summary_interval_minutes
    #         if project.auto_summary_interval_minutes is not None
    #         else 30
    #     )
    #     return {
    #         "project_id": project_id,
    #         "auto_summary_enabled": bool(mem.get("auto_summary_enabled", False)),
    #         "min_time_minutes": (
    #             mem.get("min_time_minutes", db_min_time)
    #             if project.auto_summary_interval_minutes is None
    #             else db_min_time
    #         ),
    #         "min_messages": int(mem.get("min_messages", 10)),
    #     }

    # def update_settings(self, project_id: int, settings: dict):
    #     min_time = max(0, int(settings.get("min_time_minutes", 30)))
    #     with self.backend.connection() as conn:
    #         self.backend.get_project(conn, project_id)
    #         self.backend.save_min_time(conn, project_id, min_time)
    #     data = {
    #         "project_id": project_id,
    #         "auto_summary_enabled": bool(settings.get("auto_summary_enabled", False)),
    #         "min_time_minutes": min_time,
    #         "min_messages": max(1, int(settings.get("min_messages", 10))),
    #     }
    #     _project_settings[project_id] = data
    #     return data

    async def run_background_summarize(self, client, project_id: int):
        now = datetime.now(timezone.utc)
        _job_status[project_id] = {
            "project_id": project_id,
            "status": "processing",
            "reason": None,
            "latest_checkpoint_id": None,
            "message": "AI is summarizing conversations in background...",
            "updated_at": now,
        }
        try:
            res = await self.summarize(client, project_id)
            latest_id = None
            try:
                checkpoints = self.get_checkpoints(project_id)
                if checkpoints:
                    latest_id = checkpoints[-1]["id"]
            except Exception:
                pass

            msg = "Conversation is up to date."

            _job_status[project_id] = {
                "project_id": project_id,
                "status": "completed",
                "reason": None,
                "latest_checkpoint_id": latest_id,
                "message": msg,
                "updated_at": datetime.now(timezone.utc),
            }
        except Exception as exc:
            _job_status[project_id] = {
                "project_id": project_id,
                "status": "failed",
                "reason": "error",
                "latest_checkpoint_id": None,
                "message": str(exc),
                "updated_at": datetime.now(timezone.utc),
            }

    async def summarize(self, client, project_id):
        with self.backend.connection() as conn:
            with self.backend.locked(conn, project_id):
                # Step 1: Get project platform
                platform = self.database_services.projects.get_server_platform(
                    project_id
                )

                if platform is None:
                    raise ValueError(f"Server with ID {project_id} not found.")

                server_id = self.database_services.projects.get_project(
                    project_id
                ).server_id
                latestTimestamp = self.database_services.projects.get_project(
                    project_id
                ).latest_summarization_time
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

                batch_size = 200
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

                    # Save the summary to the database, checkpoint will be the latest message timestamp in the batch
                    latest_timestamp = max(msg["timestamp"] for msg in batch_messages)
                    checkpoint = datetime.fromisoformat(latest_timestamp).replace(
                        tzinfo=timezone.utc
                    )
                    self.backend.save(project_id, summary.text, checkpoint)

                    # Extend the total summaries list
                    total_summaries.append(summary)

                # Update the latest extraction time for the project
                self.database_services.projects.update_latest_summarization_time(
                    server_id
                )
                return total_summaries