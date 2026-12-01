"""In-memory demo data for Proactive Notification (UC 2.13), for manual testing only.

This is NOT the repository. It stands in for one while no SQL layer reads the reminder
windows, so the member's check-in prompt, the manager's review queue and the cadence
dialog can be exercised against the real router and service over real HTTP.

Turn it on with REMINDER_DEMO_DATA=true in src/backend/.env, restart the backend (uvicorn
runs without reload), and set VITE_PROACTIVE_API=true in src/frontend/.env.local. State
lives in the process: it resets on restart and is never written to the database. Delete the
flag and this module once ReminderRepository exists.

What gets seeded, on first read, for whichever account signs in:

    member window (assigned to you)          manager window (waiting for your review)
    ---------------------------------------  ----------------------------------------
    to-do, first prompt, app + Discord       in-review, teammate's, 3rd prompt
    to-do, 4th prompt, all three channels    in-review, teammate's, first prompt
    on-going, 2nd prompt                     in-review, yours (so it is in both lists)
    rework-requested parent + its rework
      task -> only the rework task is
      reminded about
    in-review, yours -> NOT in this window

Each project gets its own copy, and the cadence differs per project (project 1 keeps the
1-day default, project 2 is 90 minutes, anything else 240) so the prompt's "comes back in
about …" line and the settings dialog show something other than one value.
"""

import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from app.schemas.reminder import DEFAULT_INTERVAL_MINUTES
from app.services.reminders.service import MANAGER_WINDOW, MEMBER_WINDOW, ReminderError


logger = logging.getLogger(__name__)

#: Task ids the demo invents, kept far from real [Task] rows to avoid confusion.
FIRST_DEMO_TASK_ID = 9001
DEFAULT_PROJECT_ID = 1
#: Stand-in assignees for the manager's review queue, so it is not all your own work.
TEAMMATE_IDS = (9101, 9102)
#: Cadence per project, to show the dialog and the prompt reading different values.
DEMO_INTERVALS = {1: DEFAULT_INTERVAL_MINUTES, 2: 90}
FALLBACK_INTERVAL = 240
#: The demo pretends the signed-in user manages every project in scope, so any account can
#: try the manager side. A repository decides this from [Project_Member] and [Role].
DEMO_MANAGES_EVERYTHING = True


def demo_enabled() -> bool:
    return os.getenv("REMINDER_DEMO_DATA", "").strip().lower() in ("true", "1", "yes")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DemoReminderBackend:
    """A ReminderBackend that keeps tasks and the cadence in memory.

    Rows deliberately omit `attempt`, `delivered_to` and `last_reminded_at` on a first
    prompt, the way a repository reading today's tables would, which lets you see
    ReminderService derive them.
    """

    def __init__(self):
        self.tasks: dict[int, dict] = {}
        self.seeded_members: set = set()
        self.seeded_projects: set = set()
        self.intervals: dict[int, int] = {}
        self.latest_reminders: dict[int, datetime] = {}
        self.unread_reminders: dict[int, set[int]] = {}
        self.due_unread_projects: set[int] = set()
        self.read_reminders: dict[int, set[int]] = {}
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
        last_reminded_hours_ago: Optional[int] = None,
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
            "last_reminded_at": (
                None
                if last_reminded_hours_ago is None
                else now - timedelta(hours=last_reminded_hours_ago)
            ),
        }
        return task_id

    def seed_member(self, user_id: int, project_id: int) -> None:
        """The tasks assigned to the signed-in user, one per case worth seeing."""
        key = (user_id, project_id)
        if key in self.seeded_members:
            return
        self.seeded_members.add(key)

        # The classic first prompt: assigned yesterday, never touched.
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
        # Asked four times already, and the bots carried every one of them.
        self.task(
            user_id,
            project_id,
            "Write the migration note for the dropped Reminder table",
            "One paragraph for the team: what replaced it and what the sweep must write.",
            "to-do",
            assigned_hours_ago=120,
            due_in_hours=4,
            attempt=4,
            delivered_to=["app", "discord", "telegram"],
            last_reminded_hours_ago=3,
        )
        # Already moving, but still the member's to finish.
        self.task(
            user_id,
            project_id,
            "Wire the reminder cadence dialog",
            "Minute-accurate input with a 30-minute floor, defaulting to one day.",
            "on-going",
            assigned_hours_ago=50,
            due_in_hours=70,
            attempt=2,
            last_reminded_hours_ago=10,
        )
        # A rework pair: the parent stays quiet, the rework task is reminded about.
        parent_id = self.task(
            user_id,
            project_id,
            "Finalize the API contract",
            "Sent back for rework by the manager.",
            "rework-requested",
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
        # Yours, but already submitted: outside the member window, inside the review one.
        self.task(
            user_id,
            project_id,
            "Split the board into one column per status",
            "Submitted for review together with the Rework column.",
            "in-review",
            assigned_hours_ago=60,
            due_in_hours=30,
            attempt=2,
            last_reminded_hours_ago=6,
        )

    def seed_project(self, project_id: int) -> None:
        """Teammates' tasks waiting for a review, seeded once per project."""
        if project_id in self.seeded_projects:
            return
        self.seeded_projects.add(project_id)

        self.task(
            TEAMMATE_IDS[0],
            project_id,
            "Validate the keyboard flow",
            "Submitted three days ago; nobody has looked at it yet.",
            "in-review",
            assigned_hours_ago=72,
            due_in_hours=12,
            attempt=3,
            delivered_to=["app", "telegram"],
            last_reminded_hours_ago=8,
        )
        self.task(
            TEAMMATE_IDS[1],
            project_id,
            "Seed the demo reminders per window",
            "Fresh out of the member's hands, so this is the first review prompt.",
            "in-review",
            assigned_hours_ago=18,
            due_in_hours=50,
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
        in_scope = self.scope(project_id, project_ids)
        for scoped in in_scope:
            self.seed_member(user_id, scoped)
            self.seed_project(scoped)

        rows: list[dict] = []
        for row in self.tasks.values():
            if row["status"] not in window:
                continue
            if row["project_id"] not in in_scope:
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

    def sweep_due_project_reminders(
        self,
        user_id: int,
        invoked_at: datetime,
        project_id: Optional[int] = None,
    ) -> list[int]:
        project_ids = [project_id] if project_id is not None else [1, 2]
        due_project_ids: list[int] = []
        for pid in project_ids:
            interval = self.intervals.get(
                pid,
                DEMO_INTERVALS.get(pid, FALLBACK_INTERVAL),
            )
            latest = self.latest_reminders.get(pid)
            due = latest is None or invoked_at - latest >= timedelta(minutes=interval)
            if due:
                self.latest_reminders[pid] = invoked_at
                self.due_unread_projects.add(pid)
                self.unread_reminders.setdefault(user_id, set()).add(pid)
                for read_project_ids in self.read_reminders.values():
                    read_project_ids.discard(pid)
                due_project_ids.append(pid)
            elif pid in self.due_unread_projects:
                if pid not in self.read_reminders.setdefault(user_id, set()):
                    self.unread_reminders.setdefault(user_id, set()).add(pid)
        return due_project_ids

    def unread_project_ids(
        self,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> list[int]:
        project_ids = self.unread_reminders.setdefault(user_id, set()).copy()
        project_ids.update(
            pid
            for pid in self.due_unread_projects
            if pid not in self.read_reminders.setdefault(user_id, set())
        )
        if project_id is not None:
            project_ids = {pid for pid in project_ids if pid == project_id}
        return sorted(project_ids)

    def mark_project_reminders_read(
        self,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> None:
        unread = self.unread_reminders.setdefault(user_id, set())
        if project_id is None:
            unread.clear()
            self.read_reminders.setdefault(user_id, set()).update(
                self.due_unread_projects
            )
        else:
            unread.discard(project_id)
            self.read_reminders.setdefault(user_id, set()).add(project_id)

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
        # A real repository writes [Feedback], which its trigger turns into a manager
        # notification. The demo only has to remember that the answer arrived.
        self.blocks.append({"task_id": task_id, "user_id": user_id, "note": note})
        row["attempt"] = (row["attempt"] or 1) + 1
        row["last_reminded_at"] = utcnow()
        logger.info("Demo block recorded on task %s: %r", task_id, note)

    def project_reminder_settings(self, project_id: int) -> dict:
        stored = self.intervals.get(project_id)
        return {
            "interval_minutes": (
                stored
                if stored is not None
                else DEMO_INTERVALS.get(project_id, FALLBACK_INTERVAL)
            ),
            "latest_reminder_time": self.latest_reminders.get(project_id),
        }

    def save_project_reminder_settings(
        self, project_id: int, interval_minutes: int
    ) -> dict:
        self.intervals[project_id] = interval_minutes
        return self.project_reminder_settings(project_id)

    # ---------- testing helpers ----------

    def reset(self) -> None:
        self.tasks.clear()
        self.seeded_members.clear()
        self.seeded_projects.clear()
        self.intervals.clear()
        self.latest_reminders.clear()
        self.unread_reminders.clear()
        self.due_unread_projects.clear()
        self.read_reminders.clear()
        self.blocks.clear()
        self.next_task_id = FIRST_DEMO_TASK_ID


#: One shared instance, so demo state survives between requests like a database would.
demo_backend = DemoReminderBackend()
