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
    # is_new: bool
    # latest_summarization_time: Optional[datetime]
    # new_messages_count: int = 0
    model: Optional[str] = None
    # tokens_used: int = 0
    reason: Literal["generated", "up_to_date", "insufficient_messages", "cached"]


class SummaryCheckpointResponse(BaseModel):
    id: int
    project_id: int
    checkpoint: datetime
    summary: str
    is_latest: bool = False


class SummaryStatusResponse(BaseModel):
    project_id: int
    status: Literal["idle", "processing", "completed", "failed"]
    reason: Optional[str] = None
    latest_checkpoint_id: Optional[int] = None
    message: Optional[str] = None
    updated_at: Optional[datetime] = None


class SummaryAsyncTriggerResponse(BaseModel):
    status: Literal["processing", "queued"] = "processing"
    message: str = "Summarization task scheduled in background."
    project_id: int


class SummarySettingsSchema(BaseModel):
    project_id: int
    auto_summary_enabled: bool = False
    min_time_minutes: int = 30
    min_messages: int = 10


class GeneratedSummary(BaseModel):
    text: str
    model: str
    tokens_used: int


class ProjectSummary(BaseModel):
    id: int
    checkpoint: Optional[datetime]
    summary: Optional[str]
    project_id: int
