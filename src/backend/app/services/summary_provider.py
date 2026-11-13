"""Integration contracts only; message ingestion and AI inference are separate tasks."""

from dataclasses import dataclass
from datetime import datetime
from typing import Optional, Protocol, TypedDict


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
        """Return messages strictly after the project's checkpoint and up to until.

        Return the complete window, or raise SummaryError; never silently truncate.
        """
        ...


class SummaryGenerator(Protocol):
    def generate(self, previous: Optional[str], messages: list[SummaryMessage], depth: str) -> GeneratedSummary:
        ...
