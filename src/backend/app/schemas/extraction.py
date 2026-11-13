"""HTTP schemas from Design V4; candidates are staged, not persisted tasks."""

from datetime import datetime
from typing import Optional

from pydantic import (
    AnyUrl,
    BaseModel,
    ConfigDict,
    Field,
    StrictStr,
    TypeAdapter,
    field_validator,
    model_validator,
)


URI = TypeAdapter(AnyUrl)


class ExtractionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Keep platform IDs as strings: Telegram IDs may be negative and Discord
    # snowflakes exceed JavaScript's safe integer range.
    channel_id: StrictStr = Field(min_length=1, max_length=100)

    @field_validator("channel_id")
    @classmethod
    def nonblank_channel(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("channel_id must not be blank")
        return value


class CandidateTask(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    ref: StrictStr = Field(min_length=1)
    description: StrictStr = Field(min_length=1, max_length=600)
    assignee_id: Optional[StrictStr] = Field(...)
    parent_ref: Optional[StrictStr] = Field(...)
    purpose: StrictStr = Field(min_length=1)
    due_date: Optional[StrictStr] = Field(...)
    attachments: list[StrictStr]

    @field_validator("description", "purpose", "ref")
    @classmethod
    def nonblank_text(cls, value):
        if not value.strip():
            raise ValueError("value must not be blank")
        return value

    @field_validator("due_date")
    @classmethod
    def offset_datetime(cls, value):
        if value is not None:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if parsed.utcoffset() is None:
                raise ValueError("due_date must include a UTC offset")
        return value

    @field_validator("attachments")
    @classmethod
    def valid_uris(cls, values):
        for value in values:
            URI.validate_python(value)
        # Preserve links character for character, as required by Design V4.
        return values


class ExtractionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    tasks: list[CandidateTask] = Field(max_length=30)
    no_task_reason: Optional[StrictStr] = Field(...)

    @model_validator(mode="after")
    def reason_matches_tasks(self):
        if self.tasks and self.no_task_reason is not None:
            raise ValueError("no_task_reason must be null when tasks are present")
        if not self.tasks and (self.no_task_reason is None or not self.no_task_reason.strip()):
            raise ValueError("no_task_reason is required when no tasks were found")
        return self
