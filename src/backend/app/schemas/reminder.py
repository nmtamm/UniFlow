"""Proactive Notification DTOs for UC 2.13 (inactivity check-in reminders).

Wire shapes are fixed by docs/api-contract/proactive-notification-api-contract.md and by
the already-written web client in src/frontend/src/services/api/dto/reminder.dto.ts.
"""

from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictStr


DatabaseId = Annotated[int, Field(strict=True, gt=0, le=2147483647)]

# Only the two values CK_Reminder_Response allows.
ReminderAnswer = Literal["Yes", "No"]
ReminderChannel = Literal["app", "discord", "telegram"]
TaskStatusName = Literal["pending-accept", "to-do", "on-going", "in-review", "done"]

# The snooze window the frontend's "Snooze 30m" button sends, and its allowed range.
DEFAULT_SNOOZE_MINUTES = 30
MIN_SNOOZE_MINUTES = 5
MAX_SNOOZE_MINUTES = 1440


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
    """One reminder as the API returns it.

    `project_id`, `attempt`, `next_reminder_at`, `snoozed_until` and `delivered_to` have
    no column on [Reminder] yet; ReminderService derives them. See ReminderBackend.
    """

    id: DatabaseId
    user_id: DatabaseId
    project_id: DatabaseId
    task_id: DatabaseId
    content: StrictStr
    reason: Optional[StrictStr] = None
    response: Optional[ReminderAnswer] = None
    #: When this reminder was last sent.
    date: datetime
    #: 1 is the first prompt; higher means it was re-sent (alternative flows 1 and 2).
    attempt: int = Field(default=1, ge=1)
    next_reminder_at: Optional[datetime] = None
    snoozed_until: Optional[datetime] = None
    delivered_to: list[ReminderChannel] = Field(default_factory=lambda: ["app"])
    task: ReminderTask


class RespondRequest(BaseModel):
    """Body of POST /reminders/{id}/respond.

    The client always sends `note` explicitly, as a string or null.
    """

    model_config = ConfigDict(extra="forbid")

    response: ReminderAnswer
    note: Optional[StrictStr] = None


class SnoozeRequest(BaseModel):
    """Body of POST /reminders/{id}/snooze. `minutes` defaults to the 30m button."""

    model_config = ConfigDict(extra="forbid")

    minutes: int = Field(
        default=DEFAULT_SNOOZE_MINUTES,
        ge=MIN_SNOOZE_MINUTES,
        le=MAX_SNOOZE_MINUTES,
    )


class RespondResult(BaseModel):
    """Answer of POST /reminders/{id}/respond.

    `task_status` is the task's status after the call, so the client never has to guess
    whether the to-do -> on-going promotion happened.
    """

    reminder: ReminderRead
    task_status: TaskStatusName
