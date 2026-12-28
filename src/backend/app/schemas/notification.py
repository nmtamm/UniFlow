from typing import Literal

from pydantic import BaseModel, Field


class Notification(BaseModel):
    invitation_status: Literal["pending", "accepted", "declined"] | None = None
    id: int = Field(..., description="ID of the notification")
    user_id: int = Field(
        ..., description="ID of the user associated with the notification"
    )
    project_id: int = Field(
        ..., description="ID of the project associated with the notification"
    )
    task_id: int | None = Field(
        ..., description="ID of the task associated with the notification"
    )
    created_at: str = Field(
        ..., description="Timestamp when the notification was created"
    )
    unread: bool = Field(..., description="Indicates if the notification is unread")
    task_title: str | None = Field(
        ..., description="Title of the task associated with the notification"
    )
    due_date: str | None = Field(
        ..., description="Due date of the task associated with the notification"
    )
    kind: str = Field(
        ...,
        description="Kind of the notification (e.g., 'task','feedback')",
    )
    event: str = Field(
        ...,
        description="Event that triggered the notification",
    )
    actor_id: int | None = Field(
        ..., description="ID of the user who triggered the notification event"
    )
    note: str = Field(
        ..., description="Additional note or message associated with the notification"
    )
    feedback_id: int | None = Field(
        ...,
        description="ID of the feedback associated with the notification (if applicable)",
    )
    feedback_reason: str | None = Field(
        None, description="Reason for the feedback, when applicable"
    )


class NotificationResponse(BaseModel):
    content: str = Field(..., description="Content of the notification")
    date: str = Field(..., description="Date of the notification")
    project_id: int = Field(
        ..., description="ID of the project associated with the notification"
    )
    task_id: int | None = Field(
        ..., description="ID of the task associated with the notification"
    )
    event: str = Field(
        ...,
        description="Event that triggered the notification",
    )
