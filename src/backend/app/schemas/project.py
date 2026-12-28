from enum import Enum
from typing import Annotated, Literal, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    field_validator,
)


class ProjectMember(BaseModel):
    user_name: str = Field(
        ..., min_length=1, max_length=100, description="Name of the project member"
    )
    messaging_account_id: str = Field(
        ...,
        min_length=1,
        max_length=100,
        description="Messaging account ID of the project member",
    )
    role: int = Field(..., description="Role of the project member in the project")

    @field_validator("user_name", "messaging_account_id", mode="before")
    @classmethod
    def trim_fields(cls, value):
        return value.strip() if isinstance(value, str) else value


class InvitationDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["accept", "decline"]


class AddProjectRequest(BaseModel):
    members: list[ProjectMember] = Field(
        ..., description="List of project members to be added to the project"
    )


class BackendProjectMember(ProjectMember):
    id: int = Field(..., description="Unique identifier for the project member")


class AutoServiceStatus(str, Enum):
    IDLE = "idle"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class Project(BaseModel):
    id: int = Field(..., description="Unique identifier for the project")
    name: str = Field(..., description="Name of the project")
    server_id: str = Field(..., description="Server ID associated with the project")
    platform: str = Field(
        ..., description="Platform of the project (e.g., Discord, Telegram)"
    )
    latest_summarization_time: Optional[str] = Field(
        None, description="Timestamp of the latest summarization for the project"
    )
    latest_extraction_time: Optional[str] = Field(
        None, description="Timestamp of the latest extraction for the project"
    )
    auto_summary_interval_minutes: int = Field(
        None, description="Interval in minutes for automatic summarization"
    )
    auto_extract_interval_minutes: int = Field(
        None, description="Interval in minutes for automatic extraction"
    )
    llm_cooldown_minutes: int = Field(
        None, description="Cooldown period in minutes for LLM usage"
    )
    latest_reminder_time: Optional[str] = Field(
        None, description="Timestamp of the latest reminder sent for the project"
    )
    reminder_interval_minutes: int = Field(
        None, description="Interval in minutes for sending reminders"
    )
    auto_summary_enabled: bool = Field(
        None, description="Flag indicating if automatic summarization is enabled"
    )
    auto_extract_enabled: bool = Field(
        None, description="Flag indicating if automatic extraction is enabled"
    )
    extraction_status: Optional[AutoServiceStatus] = Field(
        None, description="Status of the automatic extraction service"
    )
    summarization_status: Optional[AutoServiceStatus] = Field(
        None, description="Status of the automatic summarization service"
    )
    max_messages_per_llm_run: int = Field(
        None, description="Maximum number of messages to process per run"
    )


Interval = Annotated[StrictInt, Field(ge=30, le=2_147_483_647)]
AiInterval = Annotated[StrictInt, Field(ge=1, le=2_147_483_647)]
MessageLimit = Annotated[StrictInt, Field(ge=1, le=200)]


class ProjectSettingsResponse(BaseModel):
    project_id: int
    name: str
    platform: Literal["Discord", "Telegram"]
    channel: str | None
    member_count: int
    auto_extract_enabled: bool
    auto_extract_interval_minutes: int
    auto_summary_enabled: bool
    auto_summary_interval_minutes: int
    max_messages_per_llm_run: int
    llm_cooldown_minutes: int
    reminder_interval_minutes: int


class ProjectSettingsPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    auto_extract_enabled: StrictBool | None = None
    auto_extract_interval_minutes: AiInterval | None = None
    auto_summary_enabled: StrictBool | None = None
    auto_summary_interval_minutes: AiInterval | None = None
    max_messages_per_llm_run: MessageLimit | None = None
    llm_cooldown_minutes: AiInterval | None = None
    reminder_interval_minutes: Interval | None = None

    @field_validator("name", mode="before")
    @classmethod
    def normalize_name(cls, value):
        if value is None or not isinstance(value, str):
            raise ValueError("name must be a string")
        return value.strip()

    @field_validator(
        "auto_extract_enabled",
        "auto_extract_interval_minutes",
        "auto_summary_enabled",
        "auto_summary_interval_minutes",
        "max_messages_per_llm_run",
        "llm_cooldown_minutes",
        "reminder_interval_minutes",
        mode="before",
    )
    @classmethod
    def reject_null_values(cls, value):
        if value is None:
            raise ValueError("null is not allowed")
        return value

    @field_validator("name")
    @classmethod
    def validate_name_length(cls, value):
        if not 1 <= len(value) <= 60:
            raise ValueError("name must be 1-60 characters after trimming")
        return value


class ProjectSettingsMemberResponse(BaseModel):
    user_id: int
    username: str
    fullname: str | None
    messaging_account_id: str
    role: Literal["Manager", "Member", "manager", "member"]


class AddProjectSettingsMemberRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=100)
    messaging_account_id: str = Field(min_length=1, max_length=100)

    @field_validator("username", "messaging_account_id", mode="before")
    @classmethod
    def trim_required_values(cls, value):
        if not isinstance(value, str):
            raise ValueError("must be a string")
        return value.strip()


class AddProjectSettingsMembersRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    members: list[AddProjectSettingsMemberRequest] = Field(min_length=1)


class UpdateServerIdRequest(BaseModel):
    old_server_id: str = Field(..., description="The old server ID before migration")
    new_server_id: str = Field(..., description="The new server ID after migration")
