"""In-memory demo data for Proactive Notification (UC 2.13), for manual testing only.

This is NOT the repository. It stands in for one while [Project] lacks the two reminder
columns and no SQL layer exists, so the member's check-in prompt, the manager's review
monitor and the cadence dialog can be exercised against the real router and service over
real HTTP.

Turn it on with REMINDER_DEMO_DATA=true in src/backend/.env, restart the backend, and set
VITE_PROACTIVE_API=true in src/frontend/.env.local. State lives in the process: it resets
on restart and is never written to the database. Delete the flag and this module once
ReminderRepository exists.
"""

import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from ..schemas.reminder import DEFAULT_INTERVAL_MINUTES
from .reminder_services import MANAGER_WINDOW, MEMBER_WINDOW, ReminderError


logger = logging.getLogger(__name__)

#: Task ids the demo invents, kept far from real [Task] rows to avoid confusion.
FIRST_DEMO_TASK_ID = 9001
DEFAULT_PROJECT_ID = 1
#: The demo pretends this user manages every project in scope, so any account can try the
#: manager side. A repository decides this from [Project_Member] and [Role] instead.
DEMO_MANAGES_EVERYTHING = True


def demo_enabled() -> bool:
    return os.getenv("REMINDER_DEMO_DATA", "").strip().lower() in ("true", "1", "yes")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DemoReminderBackend:
    """A ReminderBackend that keeps tasks and the cadence in memory.

    Rows are seeded on first read for whichever user signs in, so any account works
    without matching a hard-coded id. One of the member's tasks is a rework pair (a parent
    in 'rework_requested' plus its open rework task) so you can see the service remind
    about the rework task only.
    """

    def __init__(self):
        self.tasks: dict[int, dict] = {}
        self.seeded: set = set()
        self.intervals: dict[int, int] = {}
        self.blocks: list[dict] = []
        self.next_task_id = FIRST_DEMO_TASK_ID

    # ---------- seeding ----------

    def task(
        self,
        user_id: int,
        project_id: int,
        title: str,
        description: str,
        status: str,
        assigned_hours_ago: int,
        due_in_hours: int,
        parent_task_id: Optional[int] = None,
        attempt: Optional[int] = None,
        delivered_to: Optional[list] = None,
    ) -> int:
        task_id = self.next_task_id
        self.next_task_id += 1
        now = utcnow()
        self.tasks[task_id] = {
            "id": task_id,
            "title": title,
            "description": description,
            "status": status,
            "project_id": project_id,
            "user_id": user_id,
            "assigned_time": now - timedelta(hours=assigned_hours_ago),
            "due_date": now + timedelta(hours=due_in_hours),
            "parent_task_id": parent_task_id,
            "attempt": attempt,
            "delivered_to": delivered_to,
            "last_reminded_at": None,
        }
        return task_id

    def seed(self, user_id: int, project_id: int) -> None:
        """Both windows for one user in one project, seeded once."""
        key = (user_id, project_id)
        if key in self.seeded:
            return
        self.seeded.add(key)

        # --- the member window ---
        self.task(
            user_id,
            project_id,
            "Review interactive prototype HTML draft",
            "Walk through the clay-style prototype, note the screens that drift from the "
            "design system, and leave comments for the UI team.",
            "to-do",
            assigned_hours_ago=26,
            due_in_hours=26,
            delivered_to=["app", "discord"],
        )
        self.task(
            user_id,
            project_id,
            "Wire the reminder cadence dialog",
            "Minute-accurate input with a 30-minute floor, defaulting to one day.",
            "on-going",
            assigned_hours_ago=50,
            due_in_hours=70,
            attempt=2,
        )
        # A rework pair: the parent stays quiet, the rework task is the one reminded about.
        parent_id = self.task(
            user_id,
            project_id,
            "Finalize the API contract",
            "Sent back for rework by the manager.",
            "rework_requested",
            assigned_hours_ago=96,
            due_in_hours=20,
        )
        self.task(
            user_id,
            project_id,
            "Rework task from task Finalize the API contract",
            "Add the 409 payload example and re-check the upload rule.",
            "to-do",
            assigned_hours_ago=8,
            due_in_hours=40,
            parent_task_id=parent_id,
        )

        # --- the manager window: waiting for this user's review ---
        self.task(
            user_id,
            project_id,
            "Validate the keyboard flow",
            "Submitted for review; nobody has looked at it yet.",
            "in-review",
            assigned_hours_ago=72,
            due_in_hours=12,
            attempt=3,
            delivered_to=["app", "telegram"],
        )

    def scope(self, project_id: Optional[int], project_ids: Optional[list]) -> list[int]:
        if project_id is not None:
            return [project_id]
        if project_ids:
            return list(project_ids)
        return [DEFAULT_PROJECT_ID]

    # ---------- ReminderBackend ----------

    def tasks_awaiting(
        self,
        audience: str,
        user_id: int,
        project_id: Optional[int] = None,
        project_ids: Optional[list[int]] = None,
    ) -> list[dict]:
        window = MANAGER_WINDOW if audience == "manager" else MEMBER_WINDOW
        rows: list[dict] = []
        for scoped in self.scope(project_id, project_ids):
            self.seed(user_id, scoped)
        for row in self.tasks.values():
            if row["status"] not in window:
                continue
            if project_id is not None and row["project_id"] != project_id:
                continue
            # The member window is about your own tasks; the manager window is about the
            # project's, whoever they are assigned to.
            if audience == "member" and row["user_id"] != user_id:
                continue
            rows.append(dict(row))
        return rows

    def get_task(self, task_id: int) -> Optional[dict]:
        row = self.tasks.get(task_id)
        return dict(row) if row else None

    def managed_project_ids(
        self, user_id: int, project_id: Optional[int] = None
    ) -> Optional[list[int]]:
        if not DEMO_MANAGES_EVERYTHING:
            return None
        return [project_id] if project_id is not None else [DEFAULT_PROJECT_ID]

    def promote_task(self, task_id: int) -> str:
        row = self.tasks.get(task_id)
        if row is None:
            raise ReminderError(404, "Task not found.")
        if row["status"] == "to-do":
            row["status"] = "on-going"
        return row["status"]

    def record_block(self, task_id: int, user_id: int, note: Optional[str]) -> None:
        row = self.tasks.get(task_id)
        if row is None:
            raise ReminderError(404, "Task not found.")
        self.blocks.append({"task_id": task_id, "user_id": user_id, "note": note})
        logger.info("Demo block recorded on task %s: %r", task_id, note)

    def project_reminder_settings(self, project_id: int) -> dict:
        return {
            "interval_minutes": self.intervals.get(
                project_id, DEFAULT_INTERVAL_MINUTES
            ),
            "latest_reminder_time": None,
        }

    def save_project_reminder_settings(
        self, project_id: int, interval_minutes: int
    ) -> dict:
        self.intervals[project_id] = interval_minutes
        return self.project_reminder_settings(project_id)

    # ---------- testing helpers ----------

    def reset(self) -> None:
        self.tasks.clear()
        self.seeded.clear()
        self.intervals.clear()
        self.blocks.clear()
        self.next_task_id = FIRST_DEMO_TASK_ID


#: One shared instance, so demo state survives between requests like a database would.
demo_backend = DemoReminderBackend()
