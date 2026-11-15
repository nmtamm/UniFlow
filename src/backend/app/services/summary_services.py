"""Incremental summary use case. Failed attempts never change the checkpoint."""

import math
import os
from datetime import datetime, timezone
from typing import Optional

from ..schemas.summary import SummaryResponse
from .summary_provider import SummaryGenerator, SummaryMessageSource
from .summary_repository import SummaryError, SummaryRepository


class SummaryService:
    def __init__(self, repository=None, source: Optional[SummaryMessageSource] = None,
                 llm: Optional[SummaryGenerator] = None, clock=None):
        self.repository = repository or SummaryRepository()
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
        with self.repository.connection() as conn:
            project = self.repository.get_project(conn, project_id)
            return self.response(project, "cached")

    def summarize(self, project_id, request):
        with self.repository.connection() as conn:
            with self.repository.locked(conn, project_id):
                project = self.repository.get_project(conn, project_id)
                # A whole-second UTC cutoff is exactly representable by SQL DATETIME.
                # Freeze it BEFORE fetching: messages arriving during inference remain
                # eligible next time, rather than being lost behind completion time.
                cutoff = self.clock().replace(microsecond=0)
                if self.source is None:
                    raise SummaryError(503, "Summary message source is not connected.")
                max_messages = int(os.getenv("SUMMARY_MAX_MESSAGES", "1000"))
                messages = self.source.fetch(conn, project, cutoff, max_messages)
                messages = [m for m in messages if m.get("content", "").strip() or m.get("attachments")]
                if len(messages) > max_messages:
                    raise SummaryError(413, "Message window exceeds SUMMARY_MAX_MESSAGES.")
                if not messages:
                    return self.response(project, "up_to_date")
                minimum = max(1, int(os.getenv("SUMMARY_MIN_NEW_MESSAGES", "10")))
                if len(messages) < minimum:
                    return self.response(project, "insufficient_messages", new_messages_count=len(messages))
                cooldown = max(0, int(os.getenv("SUMMARY_COOLDOWN_MINUTES", "30")))
                if project.checkpoint:
                    remaining = cooldown * 60 - (cutoff - project.checkpoint).total_seconds()
                    if remaining > 0:
                        raise SummaryError(429, "Summary cooldown is active.", math.ceil(remaining))
                if self.llm is None:
                    raise SummaryError(503, "AI summary generator is not connected.")
                result = self.llm.generate(project.summary, messages, request.depth)
                if not result.text or not result.text.strip():
                    raise SummaryError(502, "AI summary generator returned an empty summary.")
                self.repository.save(conn, project.id, result.text, cutoff)
                project.summary = result.text
                project.checkpoint = cutoff
                return self.response(
                    project, "generated", new_messages_count=len(messages),
                    model=result.model, tokens_used=result.tokens_used,
                )
