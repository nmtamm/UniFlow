"""Service layer and backend contract for Proactive Notification (UC 2.13).

Implements the HTTP side of the use case: list the reminders still awaiting an answer,
record the assignee's Yes/No, and promote the task to-do -> on-going on a Yes.

Out of scope here, and owned by the database task: the [Reminder] columns this service
has to derive, the SQL trigger that opens a reminder row on assignment, the scheduler
that decides when a reminder is due, and the Discord/Telegram delivery. Until a
ReminderBackend is wired into the router, every route answers 503.
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, Protocol, Union, get_args

from pydantic import ValidationError

from ..schemas.reminder import (
    DEFAULT_SNOOZE_MINUTES,
    ReminderRead,
    RespondRequest,
    RespondResult,
    TaskStatusName,
)


logger = logging.getLogger(__name__)

INVALID_RESULT = "Reminder service returned an invalid result."

TASK_STATUSES = frozenset(get_args(TaskStatusName))

#: Gap the scheduler is assumed to leave before re-sending a declined reminder. Only used
#: to fill `next_reminder_at` while [Reminder] has no column for it.
RESEND_AFTER = timedelta(hours=2)


class ReminderError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ReminderBackend(Protocol):
    """Persistence contract for [Reminder], to be implemented by the database task.

    [Reminder] currently holds only id, content, date, reason, response, user_id and
    task_id (src/database/schema.sql). Every method below may therefore omit
    `project_id`, `attempt`, `next_reminder_at`, `snoozed_until` and `delivered_to`:
    ReminderService fills them in. Once the columns exist, return them and the service
    will prefer the stored values with no change to this contract.

    Rows are plain dicts (or ReminderRead) shaped like the API response, including the
    nested `task` object built from a JOIN on [Task].
    """

    def list_pending(
        self,
        user_id: int,
        project_id: Optional[int] = None,
        user_ids: Optional[list[int]] = None,
    ) -> list[Union[ReminderRead, dict]]:
        """Reminders still awaiting an answer, i.e. [Reminder].response IS NULL.

        SELECT from [Reminder] JOIN [Task] ON task_id, restricted to `user_ids` when
        given (the manager's team monitor) and otherwise to `user_id`; filtered by
        [Task].project_id when `project_id` is given. `project_id` in each row comes from
        [Task].project_id, since [Reminder] has no such column. Must raise ReminderError
        (503) when the database is unavailable, as the other repositories do.
        """
        ...

    def get(self, reminder_id: int) -> Optional[Union[ReminderRead, dict]]:
        """One reminder with its nested task, answered or not, or None when unknown."""
        ...

    def record_response(
        self, reminder_id: int, answer: str, note: Optional[str]
    ) -> Union[ReminderRead, dict]:
        """UPDATE [Reminder] SET response = ? WHERE id = ? AND response IS NULL.

        `answer` is 'Yes' or 'No', the only values CK_Reminder_Response allows. `note` is
        the member's free-text explanation and has no column yet: drop it, or store it in
        [Reminder].reason, until the database task adds one. Returns the updated row.
        """
        ...

    def promote_task(self, task_id: int) -> str:
        """Move the task to-do -> on-going and return its status after the attempt.

        Must run in the same transaction as record_response. Reuse
        update_task_status_atomic(task_id, 'to-do', 'on-going') in
        app/services/database_services.py, which guards on the current status; return the
        task's real status when the guard rejects the move, rather than raising.
        """
        ...

    def managed_member_ids(
        self, user_id: int, project_id: Optional[int] = None
    ) -> Optional[list[int]]:
        """Members whose reminders `user_id` may read as a manager, for scope=team.

        Returns None when `user_id` manages no such project, which the service turns into
        403. Reuse get_role() in app/services/database_services.py.
        """
        ...


class SnoozeRegistry:
    """Where snoozes live until [Reminder] has a `snoozed_until` column.

    In-process only: snoozes are lost on restart and are not shared between workers. The
    endpoint exists so the web client's "Snooze 30m" button works end to end; replace
    this with the column as soon as the database task ships it.
    """

    def __init__(self):
        self._until: dict[int, datetime] = {}

    def get(self, reminder_id: int) -> Optional[datetime]:
        return self._until.get(reminder_id)

    def set(self, reminder_id: int, until: datetime) -> None:
        self._until[reminder_id] = until

    def clear(self, reminder_id: int) -> None:
        self._until.pop(reminder_id, None)

    def reset(self) -> None:
        self._until.clear()


#: Shared by every request, since it stands in for a database column.
snoozes = SnoozeRegistry()


def reset_snoozes() -> None:
    """Drop every recorded snooze. For tests."""
    snoozes.reset()


def as_utc(moment: datetime) -> datetime:
    """Read a naive DATETIME as UTC so stored and derived times stay comparable."""
    if moment.tzinfo is None:
        return moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc)


class ReminderService:
    """Application service enforcing the UC 2.13 reminder rules."""

    def __init__(
        self,
        backend: Optional[ReminderBackend] = None,
        clock=None,
        registry: Optional[SnoozeRegistry] = None,
    ):
        self.backend = backend
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        self.snoozes = registry if registry is not None else snoozes

    def connected_backend(self) -> ReminderBackend:
        if self.backend is None:
            raise ReminderError(503, "Reminder service is not connected.")
        return self.backend

    @staticmethod
    def validate(value) -> ReminderRead:
        if isinstance(value, ReminderRead):
            return value
        if not isinstance(value, dict):
            raise ReminderError(502, INVALID_RESULT)
        try:
            return ReminderRead.model_validate(value)
        except ValidationError as exc:
            raise ReminderError(502, INVALID_RESULT) from exc

    def derive(self, reminder: ReminderRead) -> ReminderRead:
        """Fill the fields [Reminder] has no column for, without overriding stored ones."""
        snoozed = reminder.snoozed_until or self.snoozes.get(reminder.id)
        if snoozed is None:
            return reminder
        return reminder.model_copy(update={"snoozed_until": snoozed})

    def is_snoozed(self, reminder: ReminderRead) -> bool:
        return (
            reminder.snoozed_until is not None
            and as_utc(reminder.snoozed_until) > self.clock()
        )

    def list_pending(
        self,
        user_id: int,
        project_id: Optional[int] = None,
        scope: str = "self",
    ) -> list[ReminderRead]:
        """Reminders awaiting an answer, newest first.

        scope='self' is the user's own; scope='team' is the pending reminders of the
        members in the projects they manage, for the manager's read-only monitor.
        """
        backend = self.connected_backend()
        user_ids: Optional[list[int]] = None
        if scope == "team":
            user_ids = backend.managed_member_ids(user_id, project_id)
            if not user_ids:
                raise ReminderError(403, "You do not manage this project.")

        results = backend.list_pending(user_id, project_id, user_ids)
        if not isinstance(results, list):
            raise ReminderError(502, INVALID_RESULT)

        pending: list[ReminderRead] = []
        for item in results:
            reminder = self.derive(self.validate(item))
            if project_id is not None and reminder.project_id != project_id:
                raise ReminderError(502, INVALID_RESULT)
            # Answered reminders are history, and a snoozed one is not due yet. The
            # backend is expected to filter both; this keeps the promise either way.
            if reminder.response is not None or self.is_snoozed(reminder):
                continue
            pending.append(reminder)

        pending.sort(key=lambda reminder: as_utc(reminder.date), reverse=True)
        return pending

    def load(self, reminder_id: int) -> ReminderRead:
        result = self.connected_backend().get(reminder_id)
        if result is None:
            raise ReminderError(404, "Reminder not found.")
        reminder = self.derive(self.validate(result))
        if reminder.id != reminder_id:
            raise ReminderError(502, INVALID_RESULT)
        return reminder

    def require_unanswered(self, reminder: ReminderRead) -> None:
        if reminder.response is not None:
            raise ReminderError(
                409, "This reminder was already answered, possibly from the chat bot."
            )

    def respond(self, reminder_id: int, request: RespondRequest) -> RespondResult:
        """Record Yes/No; a Yes also promotes the task to-do -> on-going."""
        backend = self.connected_backend()
        self.require_unanswered(self.load(reminder_id))

        answered = self.derive(
            self.validate(
                backend.record_response(reminder_id, request.response, request.note)
            )
        )
        if answered.id != reminder_id or answered.response != request.response:
            raise ReminderError(502, INVALID_RESULT)

        self.snoozes.clear(reminder_id)
        now = self.clock()

        if request.response == "Yes":
            task_status = self.promote(backend, answered)
            updates = {"next_reminder_at": None, "snoozed_until": None}
        else:
            # A No leaves the task alone and the scheduler sends another prompt.
            task_status = answered.task.status
            updates = {
                "attempt": answered.attempt + 1,
                "next_reminder_at": now + RESEND_AFTER,
                "snoozed_until": None,
            }

        reminder = answered.model_copy(
            update={**updates, "task": answered.task.model_copy(update={"status": task_status})}
        )
        return RespondResult(reminder=reminder, task_status=task_status)

    def promote(self, backend: ReminderBackend, answered: ReminderRead) -> str:
        """The task's status after a Yes.

        A Yes that cannot promote the task still counts as answered, so a failed or
        rejected promotion falls back to the status the task already has instead of
        failing the request.
        """
        try:
            status = backend.promote_task(answered.task_id)
        except ReminderError:
            raise
        except Exception:
            logger.exception(
                "Could not promote task %s after a reminder answer", answered.task_id
            )
            return answered.task.status
        if status not in TASK_STATUSES:
            logger.error("Task %s reported unknown status %r", answered.task_id, status)
            return answered.task.status
        return status

    def snooze(
        self, reminder_id: int, minutes: int = DEFAULT_SNOOZE_MINUTES
    ) -> ReminderRead:
        """Postpone the next reminder without recording an answer."""
        reminder = self.load(reminder_id)
        self.require_unanswered(reminder)

        until = self.clock() + timedelta(minutes=minutes)
        self.snoozes.set(reminder_id, until)
        return reminder.model_copy(
            update={"snoozed_until": until, "next_reminder_at": until}
        )
