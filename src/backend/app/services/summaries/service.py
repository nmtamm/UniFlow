"""Incremental summary use case. Failed attempts never change the checkpoint."""

import math
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, ContextManager, Optional, Protocol, TypedDict

from ...schemas.summary import SummaryResponse
from .repository import ProjectSummary, SummaryError, SummaryRepository, utc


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
    ) -> GeneratedSummary:
        ...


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


# In-memory stores for background jobs and project settings across requests
_job_status: dict[int, dict] = {}
_project_settings: dict[int, dict] = {}


class SummaryService:
    def __init__(
        self,
        backend: Optional[SummaryBackend] = None,
        source: Optional[SummaryMessageSource] = None,
        llm: Optional[SummaryGenerator] = None,
        clock=None,
    ):
        self.backend: SummaryBackend = (
            backend if backend is not None else SummaryRepository()
        )
        self.source = source
        self.llm = llm
        self.clock = clock or (lambda: datetime.now(timezone.utc))

    @staticmethod
    def response(project, reason, **kwargs):
        return SummaryResponse(
            project_id=project.id, summary=project.summary,
            latest_summarization_time=project.checkpoint,
            is_new=reason == "generated", reason=reason, **kwargs,
        )

    def get(self, project_id):
        with self.backend.connection() as conn:
            project = self.backend.get_project(conn, project_id)
            return self.response(project, "cached")

    def get_checkpoints(self, project_id: int):
        with self.backend.connection() as conn:
            return self.backend.get_checkpoints(conn, project_id)

    def get_status(self, project_id: int):
        with self.backend.connection() as conn:
            self.backend.get_project(conn, project_id)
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

    def get_settings(self, project_id: int):
        with self.backend.connection() as conn:
            project = self.backend.get_project(conn, project_id)
        mem = _project_settings.get(project_id, {})
        db_min_time = (
            project.auto_summary_interval_minutes
            if project.auto_summary_interval_minutes is not None
            else 30
        )
        return {
            "project_id": project_id,
            "auto_summary_enabled": bool(mem.get("auto_summary_enabled", False)),
            "min_time_minutes": mem.get("min_time_minutes", db_min_time)
            if project.auto_summary_interval_minutes is None
            else db_min_time,
            "min_messages": int(mem.get("min_messages", 10)),
        }

    def update_settings(self, project_id: int, settings: dict):
        min_time = max(0, int(settings.get("min_time_minutes", 30)))
        with self.backend.connection() as conn:
            self.backend.get_project(conn, project_id)
            self.backend.save_min_time(conn, project_id, min_time)
        data = {
            "project_id": project_id,
            "auto_summary_enabled": bool(settings.get("auto_summary_enabled", False)),
            "min_time_minutes": min_time,
            "min_messages": max(1, int(settings.get("min_messages", 10))),
        }
        _project_settings[project_id] = data
        return data

    def run_background_summarize(self, project_id: int, request):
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
            res = self.summarize(project_id, request)
            latest_id = None
            try:
                checkpoints = self.get_checkpoints(project_id)
                if checkpoints:
                    latest_id = checkpoints[-1]["id"]
            except Exception:
                pass

            msg = "Conversation is up to date."
            if res.reason == "generated":
                msg = f"Summary updated with {res.new_messages_count} new messages."
            elif res.reason == "insufficient_messages":
                msg = f"Only {res.new_messages_count} new messages, below threshold."

            _job_status[project_id] = {
                "project_id": project_id,
                "status": "completed",
                "reason": res.reason,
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

    def summarize(self, project_id, request):
        with self.backend.connection() as conn:
            with self.backend.locked(conn, project_id):
                project = self.backend.get_project(conn, project_id)
                # A whole-second UTC cutoff is exactly representable by SQL DATETIME.
                # Freeze it BEFORE fetching: messages arriving during inference remain
                # eligible next time, rather than being lost behind completion time.
                cutoff = self.clock().replace(microsecond=0)
                if self.source is None:
                    raise SummaryError(503, "Summary message source is not connected.")
                max_messages = max(1, int(os.getenv("SUMMARY_MAX_MESSAGES", "1000")))
                messages = self.source.fetch(conn, project, cutoff, max_messages)
                messages = [m for m in messages if m.get("content", "").strip() or m.get("attachments")]
                if not messages:
                    return self.response(project, "up_to_date")
                minimum = max(1, int(os.getenv("SUMMARY_MIN_NEW_MESSAGES", "10")))
                if len(messages) < minimum:
                    return self.response(project, "insufficient_messages", new_messages_count=len(messages))
                env_cd = max(0, int(os.getenv("SUMMARY_COOLDOWN_MINUTES", "30")))
                llm_cd = (
                    max(0, project.llm_cooldown_minutes)
                    if project.llm_cooldown_minutes is not None
                    else env_cd
                )
                auto_cd = (
                    max(0, project.auto_summary_interval_minutes)
                    if project.auto_summary_interval_minutes is not None
                    else 0
                )
                remaining = 0.0
                if project.checkpoint:
                    remaining = max(
                        remaining,
                        auto_cd * 60 - (cutoff - project.checkpoint).total_seconds(),
                        llm_cd * 60 - (cutoff - project.checkpoint).total_seconds(),
                    )
                if project.last_extraction_time:
                    remaining = max(
                        remaining,
                        llm_cd * 60 - (cutoff - project.last_extraction_time).total_seconds(),
                    )
                if remaining > 0:
                    raise SummaryError(429, "Summary cooldown is active.", math.ceil(remaining))
                if self.llm is None:
                    raise SummaryError(503, "AI summary generator is not connected.")

                batches = [
                    messages[i : i + max_messages]
                    for i in range(0, len(messages), max_messages)
                ]
                total_tokens = 0
                last_model = ""
                for idx, batch in enumerate(batches):
                    result = self.llm.generate(project.summary, batch, request.depth)
                    if not result.text or not result.text.strip():
                        raise SummaryError(502, "AI summary generator returned an empty summary.")
                    batch_cp = (
                        utc(batch[-1].get("timestamp")) or cutoff
                        if idx < len(batches) - 1
                        else cutoff
                    )
                    self.backend.save(conn, project.id, result.text, batch_cp)
                    if hasattr(conn, "commit"):
                        conn.commit()
                    project.summary = result.text
                    project.checkpoint = batch_cp
                    total_tokens += result.tokens_used
                    last_model = result.model

                return self.response(
                    project, "generated", new_messages_count=len(messages),
                    model=last_model, tokens_used=total_tokens,
                )
