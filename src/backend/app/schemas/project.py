from pydantic import BaseModel, Field
from typing import Optional


class ProjectMember(BaseModel):
    user_name: str = Field(..., description="Name of the project member")
    messaging_account_id: str = Field(
        ..., description="Messaging account ID of the project member"
    )
    role: int = Field(..., description="Role of the project member in the project")


class AddProjectRequest(BaseModel):
    members: list[ProjectMember] = Field(
        ..., description="List of project members to be added to the project"
    )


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
