"""The seeded demo task rows behave like the current reminder contract.

The demo no longer needs a special backend: the service reads task rows from
``DatabaseServices.projects``/``tasks`` and derives reminders from their status. These
tests use in-memory rows for that seam so manual demo data cannot drift from the API.
"""

import unittest
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.reminder_router import router
from app.services.reminders.service import ReminderService
from app.utils.auth_token import get_current_user_id

USER = 7
PROJECT_ID = 1


def row(task_id, status, user_id=USER):
    return {
        "id": task_id,
        "title": f"{status} task",
        "description": "Seeded demo row",
        "status": status,
        "project_id": PROJECT_ID,
        "user_id": user_id,
        "assigned_time": "2026-11-23T07:00:00Z",
        "due_date": "2026-11-25T17:00:00+07:00",
        "parent_task_id": None,
    }


class ReminderDemoDataTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            row(9001, "to-do"),
            row(9002, "on-going"),
            row(9003, "pending-accept"),
            row(9004, "in-review", user_id=9101),
            row(9005, "done"),
            row(9006, "rework-requested"),
        ]
        self.db = Mock()
        self.db.projects.get_unread_project_ids.return_value = [PROJECT_ID]
        self.db.projects.get_role.return_value = "Manager"
        self.db.tasks.get_project_tasks_for_reminders.return_value = self.rows
        self.service = ReminderService()
        self.service.database_services = self.db

        self.app = FastAPI()
        self.app.dependency_overrides[get_current_user_id] = lambda: USER
        self.app.include_router(router, prefix="/api")
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def pending(self, scope="self"):
        with patch(
            "app.routers.reminder_router.ReminderService", return_value=self.service
        ):
            response = self.client.get(
                f"/api/{USER}/reminders",
                params={"project_id": PROJECT_ID, "scope": scope},
            )
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_member_window_covers_pending_to_do_and_on_going(self):
        statuses = {item["task"]["status"] for item in self.pending()}
        self.assertEqual(statuses, {"pending-accept", "to-do", "on-going"})

    def test_member_window_excludes_review_done_and_rework(self):
        titles = {item["task"]["title"] for item in self.pending()}
        self.assertNotIn("in-review task", titles)
        self.assertNotIn("done task", titles)
        self.assertNotIn("rework-requested task", titles)

    def test_team_scope_includes_the_review_queue(self):
        review = self.pending(scope="team")
        self.assertTrue(any(item["task"]["status"] == "in-review" for item in review))
        self.assertTrue(any(item["user_id"] != USER for item in review))
        self.assertFalse(any(item["task"]["status"] == "done" for item in review))
        self.assertFalse(
            any(item["task"]["status"] == "rework-requested" for item in review)
        )

    def test_read_projects_drop_out_of_the_reminder_list(self):
        self.db.projects.get_unread_project_ids.return_value = []
        self.assertEqual(self.pending(), [])

    def test_mark_read_records_the_project_for_the_user(self):
        with patch(
            "app.routers.reminder_router.ReminderService", return_value=self.service
        ):
            response = self.client.post(
                f"/api/{USER}/projects/{PROJECT_ID}/reminders/read"
            )
        self.assertEqual(response.status_code, 204)
        self.db.projects.mark_project_reminders_read.assert_called_once_with(
            user_id=USER, project_id=PROJECT_ID
        )


if __name__ == "__main__":
    unittest.main()
