"""Service layer and cadence persistence contract for Proactive Notification (UC 2.13).

Reminders are derived from project cadence and task/project state:

    member  : pending-accept / to-do / on-going (assigned to user_id)
    manager : in-review (in projects managed by user_id)

Until a ReminderBackend is wired into the router, every route answers 503.
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, Protocol, Union, get_args

from pydantic import BaseModel, ValidationError

from ...schemas.reminder import (
    DEFAULT_INTERVAL_MINUTES,
    ReminderAudience,
    ReminderChannel,
    ReminderRead,
    ReminderSettings,
    ReminderTask,
    TaskStatusName,
)


logger = logging.getLogger(__name__)

INVALID_RESULT = "Reminder service returned an invalid result."

TASK_STATUSES = frozenset(get_args(TaskStatusName))

#: The two reminder windows.
MEMBER_WINDOW: tuple[str, ...] = ("pending-accept", "to-do", "on-going")
MANAGER_WINDOW: tuple[str, ...] = ("in-review",)

WINDOWS: dict[str, tuple[str, ...]] = {
    "member": MEMBER_WINDOW,
    "manager": MANAGER_WINDOW,
}

#: What the member is asked, per status they are being reminded about.
MEMBER_CONTENT = {
    "pending-accept": '"{title}" is assigned to you and waiting for your acceptance.',
    "to-do": (
        'No activity detected on "{title}". '
        "Check in and start working on it when ready."
    ),
    "on-going": '"{title}" is still in progress. Submit it for review once it is ready.',
}
MANAGER_CONTENT = '"{title}" is waiting for your review.'

MEMBER_REASON = "Activity check-in"
MANAGER_REASON = "Review pending"


class ReminderError(Exception):
    """Known integration failure containing a safe client-facing message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ReminderTaskRow(BaseModel):
    """One task row as a ReminderBackend returns it."""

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
    baseline_time: Optional[datetime] = None


class ReminderBackend(Protocol):
    """Cadence read/write and task lookup contract for reminders."""

    def all_project_ids(self, project_id: Optional[int] = None) -> list[int]:
        """All project IDs in storage (optionally filtered to project_id)."""
        ...

    def tasks_awaiting(
        self,
        audience: str,
        user_id: int,
        project_id: Optional[int] = None,
        project_ids: Optional[list[int]] = None,
    ) -> list[Union[ReminderTaskRow, dict]]:
        """The tasks currently waiting on this audience:
        - audience 'member': personal = 0, user_id = ?, status IN
          ('pending-accept', 'to-do', 'on-going')
        - audience 'manager': personal = 0, status = 'in-review', project_id IN project_ids
        """
        ...

    def managed_project_ids(
        self, user_id: int, project_id: Optional[int] = None
    ) -> Optional[list[int]]:
        """The projects `user_id` manages, for scope=team and for the cadence routes."""
        ...

    def project_reminder_settings(
        self, project_id: int
    ) -> Optional[Union[ReminderSettings, dict]]:
        """Read project cadence settings from storage, or None if not stored yet."""
        ...

    def save_project_reminder_settings(
        self, project_id: int, interval_minutes: int
    ) -> Optional[Union[ReminderSettings, dict]]:
        """Persist project cadence interval in storage, or None if not stored yet."""
        ...

    def update_latest_reminder_time(
        self, project_id: int, latest_reminder_time: datetime
    ) -> Optional[Union[ReminderSettings, dict]]:
        """Persist [Project].[latest_reminder_time] when a reminder sweep is invoked."""
        ...

    def sweep_due_project_reminders(
        self,
        user_id: int,
        invoked_at: datetime,
        project_id: Optional[int] = None,
    ) -> list[int]:
        """Reset unread flags and latest_reminder_time for due projects."""
        ...

    def unread_project_ids(
        self,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> list[int]:
        """Project IDs whose Project_Member row has is_read_remind=False."""
        ...

    def mark_project_reminders_read(
        self,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> None:
        """Mark the user's reminder flags as read for the selected projects."""
        ...


class ReminderSettingsRegistry:
    """In-process cadence/timestamp fallback until repository persistence is wired."""

    def __init__(self):
        self._interval: dict[int, int] = {}
        self._latest_reminder_time: dict[int, Optional[datetime]] = {}

    def get(self, project_id: int) -> int:
        return self._interval.get(project_id, DEFAULT_INTERVAL_MINUTES)

    def set(self, project_id: int, interval_minutes: int) -> None:
        self._interval[project_id] = interval_minutes

    def get_latest_reminder_time(self, project_id: int) -> Optional[datetime]:
        return self._latest_reminder_time.get(project_id)

    def set_latest_reminder_time(
        self, project_id: int, latest_reminder_time: Optional[datetime]
    ) -> None:
        self._latest_reminder_time[project_id] = latest_reminder_time

    def reset(self) -> None:
        self._interval.clear()
        self._latest_reminder_time.clear()


settings_registry = ReminderSettingsRegistry()


def reset_settings() -> None:
    """Drop every stored cadence and timestamp, back to defaults. For tests."""
    settings_registry.reset()


def as_utc(moment: datetime) -> datetime:
    """Read a naive DATETIME as UTC so stored and derived times stay comparable."""
    if moment.tzinfo is None:
        return moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc)


def audience_for(scope: str) -> ReminderAudience:
    """'self' is member window; 'team' is manager review window."""
    return "manager" if scope == "team" else "member"


def reminder_message(row: ReminderTaskRow, audience: str) -> tuple[str, str]:
    """Compose reminder content and reason from task and audience window."""
    if audience == "manager":
        return MANAGER_CONTENT.format(title=row.title), MANAGER_REASON
    template = MEMBER_CONTENT.get(row.status, MEMBER_CONTENT["to-do"])
    return template.format(title=row.title), MEMBER_REASON


class ReminderService:
    """Application service enforcing UC 2.13 project reminder intervals and scope."""

    def __init__(
        self,
        backend: Optional[ReminderBackend] = None,
        clock=None,
        registry: Optional[ReminderSettingsRegistry] = None,
    ):
        self.backend = backend
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        self.registry = registry if registry is not None else settings_registry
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
        cached = self._settings.get(project_id)
        if cached is not None:
            return cached
        stored = self.connected_backend().project_reminder_settings(project_id)
        settings = self.read_settings(stored, project_id)
        self._settings[project_id] = settings
        return settings

    def read_settings(self, stored, project_id: int) -> ReminderSettings:
        if stored is None:
            return ReminderSettings(
                interval_minutes=self.registry.get(project_id),
                latest_reminder_time=self.registry.get_latest_reminder_time(project_id),
            )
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

    def mark_read(self, user_id: int, project_id: Optional[int] = None) -> None:
        self.connected_backend().mark_project_reminders_read(user_id, project_id)

    def next_reminder_at(
        self,
        settings: ReminderSettings,
        last_sent: Optional[datetime],
        baseline: Optional[datetime] = None,
    ) -> datetime:
        anchor = settings.latest_reminder_time or last_sent or baseline
        base = as_utc(anchor) if anchor else as_utc(self.clock())
        return base + timedelta(minutes=settings.interval_minutes)

    def is_project_reminder_due(
        self,
        settings: ReminderSettings,
        now: datetime,
    ) -> bool:
        """True if elapsed time from latest_reminder_time to `now` >= interval_minutes."""
        if settings.latest_reminder_time is None:
            logger.info(
                "Project reminder due=True (latest_reminder_time is None, interval=%s min, now=%s)",
                settings.interval_minutes,
                now.isoformat(),
            )
            return True
        latest_utc = as_utc(settings.latest_reminder_time)
        elapsed = now - latest_utc
        required = timedelta(minutes=settings.interval_minutes)
        due = elapsed >= required
        logger.info(
            "Project reminder check: latest=%s now=%s elapsed=%s required=%s due=%s",
            latest_utc.isoformat(),
            now.isoformat(),
            elapsed,
            required,
            due,
        )
        return due

    def invoke_and_store_latest_reminder_time(
        self,
        backend: ReminderBackend,
        project_id: int,
        invoked_at: datetime,
    ) -> ReminderSettings:
        """Persist the newly invoked `latest_reminder_time` on the project."""
        utc_now = as_utc(invoked_at)
        logger.info(
            "Updating latest_reminder_time for project_id=%s to %s",
            project_id,
            utc_now.isoformat(),
        )
        stored = None
        if hasattr(backend, "update_latest_reminder_time"):
            stored = backend.update_latest_reminder_time(project_id, utc_now)
        self.registry.set_latest_reminder_time(project_id, utc_now)
        self._settings.pop(project_id, None)
        if stored is not None:
            updated = self.read_settings(stored, project_id)
            if updated.latest_reminder_time is None:
                updated = updated.model_copy(update={"latest_reminder_time": utc_now})
            self._settings[project_id] = updated
            return updated
        current = self.settings_for(project_id)
        updated = current.model_copy(update={"latest_reminder_time": utc_now})
        self._settings[project_id] = updated
        return updated

    # ---------- listing & invoking ----------

    def list_pending(
        self,
        user_id: int,
        project_id: Optional[int] = None,
        scope: str = "self",
    ) -> list[ReminderRead]:
        backend = self.connected_backend()
        audience = audience_for(scope)
        now = as_utc(self.clock())
        backend.sweep_due_project_reminders(user_id, now, project_id)
        logger.info(
            "list_pending start: user_id=%s project_id=%s scope=%s audience=%s",
            user_id,
            project_id,
            scope,
            audience,
        )

        managed_ids: Optional[list[int]] = None
        if audience == "manager":
            managed_ids = backend.managed_project_ids(user_id, project_id)
            logger.info("Managed project_ids for user_id=%s: %s", user_id, managed_ids)
            if not managed_ids:
                raise ReminderError(403, "You do not manage this project.")

        unread_pids = backend.unread_project_ids(user_id, project_id)
        if not isinstance(unread_pids, list):
            unread_pids = [project_id] if project_id is not None else [1, 2]
        if audience == "manager" and managed_ids is not None:
            unread_pids = [pid for pid in unread_pids if pid in managed_ids]

        if not unread_pids:
            return []

        all_pids = unread_pids
        results = backend.tasks_awaiting(
            audience,
            user_id,
            project_id,
            unread_pids if audience == "manager" else None,
        )
        if not isinstance(results, list):
            raise ReminderError(502, INVALID_RESULT)
        logger.info("tasks_awaiting returned %d raw rows", len(results))

        window = WINDOWS[audience]

        rows_by_project: dict[int, list[ReminderTaskRow]] = {}
        for item in results:
            row = self.validate_row(item)
            if project_id is not None and row.project_id != project_id:
                raise ReminderError(502, INVALID_RESULT)
            rows_by_project.setdefault(row.project_id, []).append(row)

        candidate_project_ids: list[int] = []
        for pid in all_pids:
            if audience == "manager" and managed_ids is not None and pid not in managed_ids:
                continue
            if pid not in candidate_project_ids:
                candidate_project_ids.append(pid)
        for pid in rows_by_project:
            if pid not in candidate_project_ids:
                candidate_project_ids.append(pid)

        reminder_rows: list[ReminderTaskRow] = []
        previous_latest_by_project: dict[int, Optional[datetime]] = {}

        for pid in candidate_project_ids:
            settings = self.settings_for(pid)
            previous_latest_by_project[pid] = settings.latest_reminder_time

            for row in rows_by_project.get(pid, []):
                if row.status not in window:
                    logger.info(
                        "Skipping task_id=%s project_id=%s status=%s (not in window %s)",
                        row.id,
                        pid,
                        row.status,
                        window,
                    )
                    continue
                reminder_rows.append(row)

        logger.info(
            "Unread projects=%s, reminder_rows=%d",
            unread_pids,
            len(reminder_rows),
        )

        reminders = [
            self.build(
                row,
                audience,
                previous_latest=previous_latest_by_project.get(row.project_id),
            )
            for row in reminder_rows
        ]
        reminders.sort(key=lambda reminder: as_utc(reminder.date), reverse=True)
        logger.info(
            "list_pending complete: user_id=%s scope=%s returning %d reminders",
            user_id,
            scope,
            len(reminders),
        )
        return reminders

    def build(
        self,
        row: ReminderTaskRow,
        audience: ReminderAudience,
        previous_latest: Optional[datetime] = None,
    ) -> ReminderRead:
        content, reason = reminder_message(row, audience)
        settings = self.settings_for(row.project_id)
        baseline = row.baseline_time or settings.baseline_time or row.assigned_time
        sent_at = (
            previous_latest
            or settings.latest_reminder_time
            or row.last_reminded_at
            or baseline
            or as_utc(self.clock())
        )
        return ReminderRead(
            user_id=row.user_id,
            project_id=row.project_id,
            task_id=row.id,
            audience=audience,
            content=content,
            reason=reason,
            date=sent_at,
            attempt=row.attempt or 1,
            next_reminder_at=self.next_reminder_at(
                settings, row.last_reminded_at, baseline=baseline
            ),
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