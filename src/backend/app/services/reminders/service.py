"""Service layer and cadence persistence contract for Proactive Notification (UC 2.13).

Reminders are derived from project cadence and task/project state:

    member  : pending-accept / to-do / on-going (assigned to user_id)
    manager : in-review (in projects managed by user_id)

ReminderService defaults to the SQL repository and can accept an alternate backend.
"""

import logging
import asyncio

from datetime import datetime, timedelta
from typing import Optional, get_args
from pydantic import BaseModel

# Import all necessary schemas
from ...schemas.project import Project
from ...schemas.reminder import (
    DEFAULT_INTERVAL_MINUTES,
    ReminderAudience,
    ReminderChannel,
    ReminderRead,
    ReminderTask,
    TaskStatusName,
)

# Import all necessary repositories
from ..database_services import DatabaseServices

# Import all necessary error classes
from ...error.reminder import ReminderError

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


class ReminderTaskRow(BaseModel):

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
    ):
        self.database_services = DatabaseServices()

    async def mark_read(self, user_id: int, project_id: Optional[int] = None) -> None:
        await asyncio.to_thread(
            self.database_services.projects.mark_project_reminders_read,
            user_id=user_id,
            project_id=project_id,
        )

    async def list_pending(
        self,
        user_id: int,
        project_id: int,
        scope: str = "self",
    ) -> list[ReminderRead]:
        # Only send reminders for tasks in unread projects
        unread_project_ids = await asyncio.to_thread(
            self.database_services.projects.get_unread_project_ids, user_id
        )

        # If the project_id is not in the unread list, return an empty list
        if project_id not in unread_project_ids:
            logger.info(
                "list_pending: user_id=%s scope=%s project_id=%s is read, returning 0 reminders",
                user_id,
                scope,
                project_id,
            )
            return []

        audience = audience_for(scope)

        if audience == "manager":
            role = await asyncio.to_thread(
                self.database_services.projects.get_role, user_id, project_id
            )
            if not role or role.lower() != "manager":
                raise ReminderError(
                    403, "Only project managers can view team reminders."
                )

        # Load lightweight task rows only after scope authorization succeeds.
        tasks = await asyncio.to_thread(
            self.database_services.tasks.get_project_tasks_for_reminders, project_id
        )

        if audience == "manager":
            filtered_tasks = [
                task
                for task in tasks
                if task.get("status") in MANAGER_WINDOW
            ]
        elif audience == "member":
            filtered_tasks = [
                task
                for task in tasks
                if task.get("status") in MEMBER_WINDOW
                and task.get("user_id") == user_id
            ]
        else:
            raise ReminderError(400, f"Invalid audience: {audience}")

        reminders = [
            self.build(
                ReminderTaskRow(**row),
                audience=audience,
            )
            for row in filtered_tasks
        ]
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
    ) -> ReminderRead:
        content, reason = reminder_message(row, audience)
        return ReminderRead(
            user_id=row.user_id,
            project_id=row.project_id,
            task_id=row.id,
            audience=audience,
            content=content,
            task=ReminderTask(
                id=row.id,
                title=row.title,
                description=row.description,
                status=row.status,
                assigned_time=row.assigned_time,
                due_date=row.due_date,
            ),
        )
