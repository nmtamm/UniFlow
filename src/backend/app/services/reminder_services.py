"""Service layer and backend contract for Proactive Notification (UC 2.13).

A reminder is derived, not stored. [Reminder] is gone: what exists is a task sitting in a
status that waits on somebody, plus the cadence the project's manager set. Two windows,
neither of which looks at the due date:

    member  : to-do / on-going / rework_requested  ->  stops at in-review
    manager : in-review                            ->  stops at done

Out of scope here, and owned by the database task: the two [Project] columns this service
derives (`reminder_interval_minutes`, `latest_reminder_time`), widening CK_Task_Status for
'rework_requested', dropping [Reminder], the sweep that writes [Notification] rows on the
cadence, and the Discord/Telegram delivery. Until a ReminderBackend is wired into the
router, every route answers 503.
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, Protocol, Union, get_args

from pydantic import BaseModel, ValidationError

from ..schemas.reminder import (
    DEFAULT_INTERVAL_MINUTES,
    ReminderAudience,
    ReminderChannel,
    ReminderRead,
    ReminderSettings,
    ReminderTask,
    RespondRequest,
    RespondResult,
    TaskStatusName,
)


logger = logging.getLogger(__name__)

INVALID_RESULT = "Reminder service returned an invalid result."

TASK_STATUSES = frozenset(get_args(TaskStatusName))

#: The two reminder windows. A task leaves a window by moving forward, not by a deadline.
MEMBER_WINDOW: tuple[str, ...] = ("to-do", "on-going", "rework_requested")
MANAGER_WINDOW: tuple[str, ...] = ("in-review",)

WINDOWS: dict[str, tuple[str, ...]] = {
    "member": MEMBER_WINDOW,
    "manager": MANAGER_WINDOW,
}

#: What the member is asked, per status they are being reminded about.
MEMBER_CONTENT = {
    "to-do": (
        'No activity detected on "{title}" since it was assigned. '
        "Confirm if you are working on it."
    ),
    "on-going": '"{title}" is still in progress. Submit it for review once it is ready.',
    "rework_requested": (
        '"{title}" was sent back for rework. Submit it for review again once it is ready.'
    ),
}
MANAGER_CONTENT = '"{title}" has been waiting for your review since it was submitted.'

MEMBER_REASON = "Inactivity check-in"
MANAGER_REASON = "Review pending"

MANAGER_CANNOT_ANSWER = (
    "A review reminder is cleared by reviewing the task, not by answering here."
)


class ReminderError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ReminderTaskRow(BaseModel):
    """One task row as a ReminderBackend returns it: [Task] columns, nothing invented.

    The service composes `content`, `reason`, `audience` and `next_reminder_at` from this,
    so the repository only has to SELECT. The three optional fields at the end exist for
    the scheduler: supply them once [Notification] records the sends, and the service
    prefers them over its defaults.
    """

    id: int
    title: str
    description: Optional[str] = None
    status: TaskStatusName
    project_id: int
    user_id: int
    assigned_time: Optional[datetime] = None
    due_date: Optional[datetime] = None
    parent_task_id: Optional[int] = None

    attempt: Optional[int] = None
    delivered_to: Optional[list[ReminderChannel]] = None
    last_reminded_at: Optional[datetime] = None


class ReminderBackend(Protocol):
    """Persistence contract for the reminder windows, implemented by the database task.

    Everything below reads tables that already exist ([Task], [Project], [Project_Member],
    [Role]) except the two [Project] columns the settings methods need; those methods may
    return None until the columns ship and the service will keep the cadence in process.
    Must raise ReminderError(503) when the database is unavailable, as the other
    repositories do.
    """

    def tasks_awaiting(
        self,
        audience: str,
        user_id: int,
        project_id: Optional[int] = None,
        project_ids: Optional[list[int]] = None,
    ) -> list[Union[ReminderTaskRow, dict]]:
        """The tasks currently waiting on this audience.

        SELECT id, title, description, status, project_id, user_id, assigned_time,
        due_date, parent_task_id FROM [Task], with no due-date condition at all:

        - audience 'member': WHERE [user_id] = ? AND [personal] = 0 AND [status] IN
          ('to-do', 'on-going', 'rework_requested').
        - audience 'manager': WHERE [status] = 'in-review' AND [personal] = 0 AND
          [project_id] IN `project_ids` (the projects this user manages).

        Filtered by [project_id] = `project_id` when one is given.
        """
        ...

    def get_task(self, task_id: int) -> Optional[Union[ReminderTaskRow, dict]]:
        """One task row in the same shape, whatever its status, or None when unknown."""
        ...

    def managed_project_ids(
        self, user_id: int, project_id: Optional[int] = None
    ) -> Optional[list[int]]:
        """The projects `user_id` manages, for scope=team and for the cadence routes.

        Returns None or an empty list when they manage none of the projects in scope,
        which the service turns into 403. Reuse get_role() in
        app/services/database_services.py.
        """
        ...

    def promote_task(self, task_id: int) -> str:
        """Move the task to-do -> on-going and return its status after the attempt.

        Reuse update_task_status_atomic(task_id, 'to-do', 'on-going') in
        app/services/database_services.py, which guards on the current status; return the
        task's real status when the guard rejects the move, rather than raising.
        """
        ...

    def record_block(self, task_id: int, user_id: int, note: Optional[str]) -> None:
        """Record a 'No' answer for the project's managers.

        The answer itself has nowhere to live now that [Reminder] is gone, so write it as
        member feedback on the task: reuse create_assignment_feedback() in
        app/services/database_services.py, which the [Feedback] trigger already turns into
        a manager notification. The task's status is left alone.
        """
        ...

    def project_reminder_settings(
        self, project_id: int
    ) -> Optional[Union[ReminderSettings, dict]]:
        """SELECT [reminder_interval_minutes], [latest_reminder_time] FROM [Project].

        Returns None while those columns do not exist, which makes the service fall back
        to its in-process cadence.
        """
        ...

    def save_project_reminder_settings(
        self, project_id: int, interval_minutes: int
    ) -> Optional[Union[ReminderSettings, dict]]:
        """UPDATE [Project] SET [reminder_interval_minutes] = ? WHERE [id] = ?.

        `interval_minutes` is already validated against CK_Project_ReminderInterval's
        range by the schema. Returns the stored settings, or None while the columns do not
        exist.
        """
        ...


class ReminderSettingsRegistry:
    """Where the reminder cadence lives until [Project] has its two columns.

    In-process only: a cadence change is lost on restart and is not shared between
    workers. The endpoint exists so the manager's settings dialog works end to end;
    replace this with the columns as soon as the database task ships them.
    """

    def __init__(self):
        self._interval: dict[int, int] = {}

    def get(self, project_id: int) -> int:
        return self._interval.get(project_id, DEFAULT_INTERVAL_MINUTES)

    def set(self, project_id: int, interval_minutes: int) -> None:
        self._interval[project_id] = interval_minutes

    def reset(self) -> None:
        self._interval.clear()


#: Shared by every request, since it stands in for a database column.
settings_registry = ReminderSettingsRegistry()


def reset_settings() -> None:
    """Drop every stored cadence, back to the 1-day default. For tests."""
    settings_registry.reset()


def as_utc(moment: datetime) -> datetime:
    """Read a naive DATETIME as UTC so stored and derived times stay comparable."""
    if moment.tzinfo is None:
        return moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc)


def audience_for(scope: str) -> ReminderAudience:
    """'self' asks about your own tasks; 'team' asks about the ones you must review."""
    return "manager" if scope == "team" else "member"


def reminder_message(row: ReminderTaskRow, audience: str) -> tuple[str, str]:
    """The reminder's content and reason, composed from the task and the window."""
    if audience == "manager":
        return MANAGER_CONTENT.format(title=row.title), MANAGER_REASON
    template = MEMBER_CONTENT.get(row.status, MEMBER_CONTENT["to-do"])
    return template.format(title=row.title), MEMBER_REASON


def drop_reworked_parents(rows: list[ReminderTaskRow]) -> list[ReminderTaskRow]:
    """One reminder per piece of work, not one per task in a rework pair.

    A manager's rework request leaves the parent in 'rework_requested' and opens a rework
    task assigned to the same member. Both are in the member's window, so remind about the
    rework task and stay quiet about the parent it belongs to.
    """
    parents_with_open_child = {
        row.parent_task_id for row in rows if row.parent_task_id is not None
    }
    return [row for row in rows if row.id not in parents_with_open_child]


class ReminderService:
    """Application service enforcing the UC 2.13 reminder rules."""

    def __init__(
        self,
        backend: Optional[ReminderBackend] = None,
        clock=None,
        registry: Optional[ReminderSettingsRegistry] = None,
    ):
        self.backend = backend
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        self.registry = registry if registry is not None else settings_registry
        #: Per-request cadence cache, so listing many tasks reads each project once.
        self._settings: dict[int, ReminderSettings] = {}

    def connected_backend(self) -> ReminderBackend:
        if self.backend is None:
            raise ReminderError(503, "Reminder service is not connected.")
        return self.backend

    @staticmethod
    def validate_row(value) -> ReminderTaskRow:
        if isinstance(value, ReminderTaskRow):
            return value
        if not isinstance(value, dict):
            raise ReminderError(502, INVALID_RESULT)
        try:
            return ReminderTaskRow.model_validate(value)
        except ValidationError as exc:
            raise ReminderError(502, INVALID_RESULT) from exc

    # ---------- cadence ----------

    def require_manager(self, user_id: int, project_id: int) -> None:
        managed = self.connected_backend().managed_project_ids(user_id, project_id)
        if not managed or project_id not in managed:
            raise ReminderError(403, "You do not manage this project.")

    def settings_for(self, project_id: int) -> ReminderSettings:
        """The project's cadence, preferring what the repository stores."""
        cached = self._settings.get(project_id)
        if cached is not None:
            return cached
        stored = self.connected_backend().project_reminder_settings(project_id)
        settings = self.read_settings(stored, project_id)
        self._settings[project_id] = settings
        return settings

    def read_settings(self, stored, project_id: int) -> ReminderSettings:
        if stored is None:
            return ReminderSettings(interval_minutes=self.registry.get(project_id))
        if isinstance(stored, ReminderSettings):
            return stored
        if not isinstance(stored, dict):
            raise ReminderError(502, INVALID_RESULT)
        try:
            return ReminderSettings.model_validate(stored)
        except ValidationError as exc:
            raise ReminderError(502, INVALID_RESULT) from exc

    def get_settings(self, user_id: int, project_id: int) -> ReminderSettings:
        self.require_manager(user_id, project_id)
        return self.settings_for(project_id)

    def update_settings(
        self, user_id: int, project_id: int, interval_minutes: int
    ) -> ReminderSettings:
        """Store the manager's cadence. The schema already enforced the 30-minute floor."""
        self.require_manager(user_id, project_id)
        stored = self.connected_backend().save_project_reminder_settings(
            project_id, interval_minutes
        )
        self.registry.set(project_id, interval_minutes)
        self._settings.pop(project_id, None)
        settings = self.read_settings(stored, project_id)
        if settings.interval_minutes != interval_minutes:
            raise ReminderError(502, INVALID_RESULT)
        return settings

    def next_reminder_at(
        self, settings: ReminderSettings, last_sent: Optional[datetime]
    ) -> datetime:
        last = settings.latest_reminder_time or last_sent
        base = as_utc(last) if last else self.clock()
        return base + timedelta(minutes=settings.interval_minutes)

    # ---------- listing ----------

    def list_pending(
        self,
        user_id: int,
        project_id: Optional[int] = None,
        scope: str = "self",
    ) -> list[ReminderRead]:
        """The reminders currently aimed at this user, newest-assigned first.

        scope='self' is the member window over their own tasks; scope='team' is the
        manager window over the tasks awaiting review in the projects they manage.
        """
        backend = self.connected_backend()
        audience = audience_for(scope)
        project_ids: Optional[list[int]] = None
        if audience == "manager":
            project_ids = backend.managed_project_ids(user_id, project_id)
            if not project_ids:
                raise ReminderError(403, "You do not manage this project.")

        results = backend.tasks_awaiting(audience, user_id, project_id, project_ids)
        if not isinstance(results, list):
            raise ReminderError(502, INVALID_RESULT)

        window = WINDOWS[audience]
        rows: list[ReminderTaskRow] = []
        for item in results:
            row = self.validate_row(item)
            if project_id is not None and row.project_id != project_id:
                raise ReminderError(502, INVALID_RESULT)
            # The backend is expected to filter by the window; this keeps the promise
            # either way, so a task that moved on never gets reminded about.
            if row.status not in window:
                continue
            rows.append(row)

        if audience == "member":
            rows = drop_reworked_parents(rows)

        reminders = [self.build(row, audience) for row in rows]
        reminders.sort(key=lambda reminder: as_utc(reminder.date), reverse=True)
        return reminders

    def build(self, row: ReminderTaskRow, audience: ReminderAudience) -> ReminderRead:
        content, reason = reminder_message(row, audience)
        settings = self.settings_for(row.project_id)
        sent_at = row.last_reminded_at or row.assigned_time or self.clock()
        return ReminderRead(
            user_id=row.user_id,
            project_id=row.project_id,
            task_id=row.id,
            audience=audience,
            content=content,
            reason=reason,
            date=sent_at,
            attempt=row.attempt or 1,
            next_reminder_at=self.next_reminder_at(settings, row.last_reminded_at),
            delivered_to=row.delivered_to or ["app"],
            task=ReminderTask(
                id=row.id,
                title=row.title,
                description=row.description,
                status=row.status,
                assigned_time=row.assigned_time,
                due_date=row.due_date,
            ),
        )

    # ---------- answering ----------

    def load_task(self, task_id: int) -> ReminderTaskRow:
        result = self.connected_backend().get_task(task_id)
        if result is None:
            raise ReminderError(404, "Task not found.")
        row = self.validate_row(result)
        if row.id != task_id:
            raise ReminderError(502, INVALID_RESULT)
        return row

    def respond(
        self, user_id: int, task_id: int, request: RespondRequest
    ) -> RespondResult:
        """Record the assignee's Yes/No. A Yes promotes the task to-do -> on-going."""
        backend = self.connected_backend()
        row = self.load_task(task_id)

        if row.status in MANAGER_WINDOW:
            raise ReminderError(403, MANAGER_CANNOT_ANSWER)
        if row.user_id != user_id:
            raise ReminderError(403, "This reminder is not yours to answer.")
        if row.status not in MEMBER_WINDOW:
            raise ReminderError(
                409, "This task already moved on, possibly from the chat bot."
            )

        if request.response == "Yes":
            task_status = self.promote(backend, row)
        else:
            # A No leaves the task alone; the managers hear about the block instead.
            task_status = row.status
            self.record_block(backend, row, user_id, request.note)

        reminder = self.build(
            row.model_copy(update={"status": task_status}), "member"
        )
        return RespondResult(reminder=reminder, task_status=task_status)

    def promote(self, backend: ReminderBackend, row: ReminderTaskRow) -> str:
        """The task's status after a Yes.

        Only a to-do task has somewhere to be promoted to. A Yes that cannot promote the
        task still counts as answered, so a failed or rejected promotion falls back to the
        status the task already has instead of failing the request.
        """
        if row.status != "to-do":
            return row.status
        try:
            status = backend.promote_task(row.id)
        except ReminderError:
            raise
        except Exception:
            logger.exception("Could not promote task %s after a reminder answer", row.id)
            return row.status
        if status not in TASK_STATUSES:
            logger.error("Task %s reported unknown status %r", row.id, status)
            return row.status
        return status

    def record_block(
        self,
        backend: ReminderBackend,
        row: ReminderTaskRow,
        user_id: int,
        note: Optional[str],
    ) -> None:
        """A No is recorded for the managers; failing to do so must not lose the answer."""
        try:
            backend.record_block(row.id, user_id, note)
        except ReminderError:
            raise
        except Exception:
            logger.exception("Could not record the block note for task %s", row.id)
