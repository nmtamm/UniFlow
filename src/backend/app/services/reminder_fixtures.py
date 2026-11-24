"""In-memory demo data for Proactive Notification (UC 2.13), for manual testing only.

This is NOT the repository. It stands in for one while [Reminder] lacks the columns the
contract needs and no SQL layer exists, so the check-in prompt, the manager's team
monitor and the Yes/No/snooze flow can be exercised against the real router and service
over real HTTP.

Turn it on with REMINDER_DEMO_DATA=true in src/backend/.env, restart the backend, and set
VITE_PROACTIVE_API=true in src/frontend/.env.local. State lives in the process: it resets
on restart and is never written to the database. Delete the flag and this module once
ReminderRepository exists.
"""

import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from .reminder_services import ReminderError


logger = logging.getLogger(__name__)

#: Task ids the demo invents, kept far from real [Task] rows to avoid confusion.
FIRST_DEMO_TASK_ID = 9001
FIRST_DEMO_REMINDER_ID = 9101
DEFAULT_PROJECT_ID = 1


def demo_enabled() -> bool:
    return os.getenv("REMINDER_DEMO_DATA", "").strip().lower() in ("true", "1", "yes")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DemoReminderBackend:
    """A ReminderBackend that keeps reminders and their tasks in memory.

    Rows are seeded on first read for whichever user signs in, so any account works
    without matching a hard-coded id. The rows deliberately omit `attempt`,
    `next_reminder_at`, `snoozed_until` and `delivered_to` on the first prompt, the way a
    repository reading today's [Reminder] would, which lets you see ReminderService
    derive them.
    """

    def __init__(self):
        self.reminders: dict[int, dict] = {}
        self.tasks: dict[int, dict] = {}
        self.seeded: set = set()
        self.next_reminder_id = FIRST_DEMO_REMINDER_ID
        self.next_task_id = FIRST_DEMO_TASK_ID

    # ---------- seeding ----------

    def task(self, title: str, description: str, assigned_hours_ago: int, due_in_hours: int) -> int:
        task_id = self.next_task_id
        self.next_task_id += 1
        now = utcnow()
        self.tasks[task_id] = {
            "id": task_id,
            "title": title,
            "description": description,
            "status": "to-do",
            "assigned_time": now - timedelta(hours=assigned_hours_ago),
            "due_date": now + timedelta(hours=due_in_hours),
        }
        return task_id

    def reminder(self, user_id: int, project_id: int, task_id: int, content: str,
                 reason: str, sent_hours_ago: int, extra: Optional[dict] = None) -> int:
        reminder_id = self.next_reminder_id
        self.next_reminder_id += 1
        row = {
            "id": reminder_id,
            "user_id": user_id,
            "project_id": project_id,
            "task_id": task_id,
            "content": content,
            "reason": reason,
            "response": None,
            "date": utcnow() - timedelta(hours=sent_hours_ago),
        }
        row.update(extra or {})
        self.reminders[reminder_id] = row
        return reminder_id

    def ensure_seeded(self, user_id: int, project_id: Optional[int]) -> None:
        """Create a small, realistic set of reminders for this user once."""
        project = project_id or DEFAULT_PROJECT_ID
        if (user_id, project) in self.seeded:
            return
        self.seeded.add((user_id, project))

        # 1. First prompt. No derived columns supplied, so attempt becomes 1 and
        #    next_reminder_at stays null.
        first = self.task(
            "Review the UI prototype",
            "Open the interactive HTML draft and leave comments on the board layout.",
            assigned_hours_ago=3,
            due_in_hours=26,
        )
        self.reminder(
            user_id, project, first,
            'No activity detected on "Review the UI prototype" since it was assigned.',
            "Inactivity check-in", sent_hours_ago=1,
        )

        # 2. A re-sent prompt, with the columns a finished [Reminder] would carry.
        second = self.task(
            "Write the sprint retro notes",
            "Summarise what blocked the team during sprint 2.",
            assigned_hours_ago=30,
            due_in_hours=8,
        )
        self.reminder(
            user_id, project, second,
            'Still no update on "Write the sprint retro notes". Are you working on it?',
            "Inactivity check-in", sent_hours_ago=4,
            extra={
                "attempt": 2,
                "next_reminder_at": utcnow() + timedelta(hours=2),
                "delivered_to": ["app", "telegram"],
            },
        )

        # 3. An answered reminder: history, so it must not appear in the pending list,
        #    and answering it again must give 409.
        third = self.task(
            "Fix the login redirect",
            "Members land on the dashboard before the session is ready.",
            assigned_hours_ago=50,
            due_in_hours=-2,
        )
        answered = self.reminder(
            user_id, project, third,
            'No activity detected on "Fix the login redirect" since it was assigned.',
            "Inactivity check-in", sent_hours_ago=20,
        )
        self.reminders[answered]["response"] = "Yes"
        self.tasks[third]["status"] = "on-going"

        # 4. A teammate's reminder, so a manager asking scope=team sees someone else's.
        teammate = user_id + 1
        fourth = self.task(
            "Prepare the demo script",
            "Draft the walkthrough for the sprint review.",
            assigned_hours_ago=6,
            due_in_hours=18,
        )
        self.reminder(
            teammate, project, fourth,
            'No activity detected on "Prepare the demo script" since it was assigned.',
            "Inactivity check-in", sent_hours_ago=2,
        )

    # ---------- ReminderBackend ----------

    def row(self, reminder: dict) -> dict:
        result = dict(reminder)
        result["task"] = dict(self.tasks[reminder["task_id"]])
        return result

    def list_pending(self, user_id: int, project_id: Optional[int] = None,
                     user_ids: Optional[list] = None) -> list:
        self.ensure_seeded(user_id, project_id)
        wanted = set(user_ids) if user_ids else {user_id}
        return [
            self.row(reminder)
            for reminder in self.reminders.values()
            if reminder["user_id"] in wanted
            and reminder["response"] is None
            and (project_id is None or reminder["project_id"] == project_id)
        ]

    def get(self, reminder_id: int) -> Optional[dict]:
        reminder = self.reminders.get(reminder_id)
        return self.row(reminder) if reminder else None

    def record_response(self, reminder_id: int, answer: str, note: Optional[str]) -> dict:
        reminder = self.reminders.get(reminder_id)
        if reminder is None:
            raise ReminderError(404, "Reminder not found.")
        reminder["response"] = answer
        if note:
            # [Reminder] has no note column; the real repository decides where this goes.
            logger.info("Reminder %s answered %s with note: %s", reminder_id, answer, note)
        return self.row(reminder)

    def promote_task(self, task_id: int) -> str:
        task = self.tasks.get(task_id)
        if task is None:
            raise ReminderError(404, "Task not found.")
        if task["status"] == "to-do":
            task["status"] = "on-going"
        return task["status"]

    def managed_member_ids(self, user_id: int, project_id: Optional[int] = None) -> Optional[list]:
        self.ensure_seeded(user_id, project_id)
        # Everyone is treated as a manager of their own demo project, so the sidebar
        # monitor has something to show. A real repository must check [Project_Member].
        return [user_id, user_id + 1]


#: One instance per process, so answers and snoozes persist between requests.
demo_backend = DemoReminderBackend()
