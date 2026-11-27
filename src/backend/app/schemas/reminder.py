"""Proactive Notification DTOs for UC 2.13 (reminder windows per audience).

Wire shapes are fixed by prepared_docs/api-contract/proactive-notification-api-contract.md
and by the web client in src/frontend/src/services/api/dto/reminder.dto.ts.

A reminder is derived, not stored: [Reminder] is gone, so there is no reminder id and no
stored response. One pending reminder exists per (task_id, audience).
"""

from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictStr


DatabaseId = Annotated[int, Field(strict=True, gt=0, le=2147483647)]

ReminderAnswer = Literal["Yes", "No"]
ReminderChannel = Literal["app", "discord", "telegram"]
#: Who a reminder is aimed at, which is also who may answer it.
ReminderAudience = Literal["member", "manager"]
TaskStatusName = Literal[
    "pending-accept", "to-do", "on-going", "in-review", "rework_requested", "done"
]

#: Reminder cadence per project, in whole minutes, so the cadence is minute-accurate.
DEFAULT_INTERVAL_MINUTES = 1440  # 1 day
MIN_INTERVAL_MINUTES = 30
MAX_INTERVAL_MINUTES = 43200  # 30 days


class ReminderTask(BaseModel):
    """Enough of the task to render the prompt without a second request.

    The client dereferences this object unconditionally, so it is never null in a
    reminder payload.
    """

    id: DatabaseId
    title: StrictStr
    description: Optional[StrictStr] = None
    status: TaskStatusName
    assigned_time: Optional[datetime] = None
    due_date: Optional[datetime] = None


class ReminderRead(BaseModel):
    """One pending reminder as the API returns it, keyed by `task_id` + `audience`.

    `attempt`, `next_reminder_at` and `delivered_to` have no storage until the scheduler
    exists; ReminderService derives them. See ReminderBackend.
    """

    user_id: DatabaseId
    project_id: DatabaseId
    task_id: DatabaseId
    audience: ReminderAudience
    content: StrictStr
    reason: Optional[StrictStr] = None
    #: When this reminder was last sent, or the task's assigned_time before the first sweep.
    date: datetime
    #: 1 is the first prompt; higher means it was re-sent.
    attempt: int = Field(default=1, ge=1)
    next_reminder_at: Optional[datetime] = None
    delivered_to: list[ReminderChannel] = Field(default_factory=lambda: ["app"])
    task: ReminderTask


class RespondRequest(BaseModel):
    """Body of POST /{user_id}/reminders/{task_id}/respond.

    The client always sends `note` explicitly, as a string or null.
    """

    model_config = ConfigDict(extra="forbid")

    response: ReminderAnswer
    note: Optional[StrictStr] = None


class RespondResult(BaseModel):
    """Answer of POST /{user_id}/reminders/{task_id}/respond.

    `task_status` is the task's status after the call, so the client never has to guess
    whether the to-do -> on-going promotion happened.
    """

    reminder: ReminderRead
    task_status: TaskStatusName


class ReminderSettings(BaseModel):
    """A project's reminder cadence, read and written by its managers.

    Whole minutes, at least MIN_INTERVAL_MINUTES apart. Maps onto the two [Project]
    columns the database task adds; until then ReminderService keeps it in process.
    """

    model_config = ConfigDict(extra="forbid")

    interval_minutes: int = Field(
        default=DEFAULT_INTERVAL_MINUTES,
        ge=MIN_INTERVAL_MINUTES,
        le=MAX_INTERVAL_MINUTES,
    )
    #: UTC moment of the project's last sweep; read-only, null until one happens.
    latest_reminder_time: Optional[datetime] = None


class ReminderSettingsUpdate(BaseModel):
    """Body of PATCH /{user_id}/projects/{project_id}/reminder-settings."""

    model_config = ConfigDict(extra="forbid")

    interval_minutes: int = Field(
        ge=MIN_INTERVAL_MINUTES,
        le=MAX_INTERVAL_MINUTES,
    )
