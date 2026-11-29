"""REST contract for incremental conversation summaries (SAD scenario 5)."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict


class SummaryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    depth: Literal["concise", "detailed", "tasks_only"] = "concise"


class SummaryResponse(BaseModel):
    project_id: int
    summary: Optional[str]
    is_new: bool
    latest_summarization_time: Optional[datetime]
    new_messages_count: int = 0
    model: Optional[str] = None
    tokens_used: int = 0
    reason: Literal["generated", "up_to_date", "insufficient_messages", "cached"]


class SummaryCheckpointResponse(BaseModel):
    id: int
    project_id: int
    checkpoint: datetime
    summary: str
    is_latest: bool = False
