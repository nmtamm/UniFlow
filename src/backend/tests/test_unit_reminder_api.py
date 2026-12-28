"""Proactive Notification HTTP & service contract tests (UC 2.13).

The router is a thin wrapper over ``ReminderService.list_pending``/``mark_read``:
``project_id`` is required, ``scope`` selects member vs manager content, and the service
derives reminders from task rows returned by the database services.
"""

import unittest
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.reminder_router import router
from app.utils.auth_token import get_current_user_id
from app.services.reminders.service import (
    MANAGER_WINDOW,
    MEMBER_WINDOW,
    ReminderService,
    ReminderTaskRow,
    audience_for,
    reminder_message,
)


NOW = "2026-11-23T09:00:00Z"


def task_row(**updates):
    row = {
        "id": 104,
        "title": "Review prototype",
        "description": "Check the interactive HTML draft and leave comments.",
        "status": "to-do",
        "project_id": 1,
        "user_id": 7,
        "assigned_time": "2026-11-23T07:00:00Z",
        "due_date": "2026-11-25T17:00:00+07:00",
        "parent_task_id": None,
    }
    row.update(updates)
    return row


class ReminderApiTests(unittest.TestCase):
    def setUp(self):
        self.db = Mock()
        self.db.projects.get_unread_project_ids.return_value = [1]
        self.db.projects.get_role.return_value = "Manager"
        self.db.tasks.get_project_tasks_for_reminders.return_value = [task_row()]

        self.service = ReminderService()
        self.service.database_services = self.db

        self.app = FastAPI()
        self.app.dependency_overrides[get_current_user_id] = lambda: 7
        self.app.include_router(router, prefix="/api")
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def test_rejects_mismatched_authenticated_user(self):
        self.app.dependency_overrides[get_current_user_id] = lambda: 8
        response = self.request(
            "GET", "/api/7/reminders", params={"project_id": 1, "scope": "self"}
        )
        self.assertEqual(response.status_code, 403)
        read_response = self.request("POST", "/api/7/projects/1/reminders/read")
        self.assertEqual(read_response.status_code, 403)

    def request(self, method, path, **kwargs):
        with patch(
            "app.routers.reminder_router.ReminderService", return_value=self.service
        ):
            return self.client.request(method, path, **kwargs)

    def test_list_requires_project_id(self):
        response = self.request("GET", "/api/7/reminders")
        self.assertEqual(response.status_code, 422)

    def test_lists_the_members_own_reminders(self):
        response = self.request(
            "GET", "/api/7/reminders", params={"project_id": 1, "scope": "self"}
        )
        self.assertEqual(response.status_code, 200)
        [reminder] = response.json()
        self.assertEqual(reminder["task_id"], 104)
        self.assertEqual(reminder["audience"], "member")
        self.assertEqual(reminder["user_id"], 7)
        self.assertEqual(reminder["project_id"], 1)
        self.assertEqual(reminder["task"]["status"], "to-do")
        self.assertIn("Review prototype", reminder["content"])
        self.assertNotIn("response", reminder)
        # The wire shape has no scheduler bookkeeping fields.
        for field in ("attempt", "reason", "delivered_to", "next_reminder_at"):
            self.assertNotIn(field, reminder)

    def test_member_window_excludes_in_review_and_rework(self):
        self.db.tasks.get_project_tasks_for_reminders.return_value = [
            task_row(id=1, status="to-do"),
            task_row(id=2, status="in-review"),
            task_row(id=3, status="rework-requested"),
            task_row(id=4, status="done"),
        ]
        response = self.request(
            "GET", "/api/7/reminders", params={"project_id": 1, "scope": "self"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["task_id"] for item in response.json()], [1])

    def test_team_scope_answers_the_manager_audience(self):
        self.db.tasks.get_project_tasks_for_reminders.return_value = [
            task_row(id=2, status="in-review"),
            task_row(id=4, status="done"),
        ]
        response = self.request(
            "GET", "/api/7/reminders", params={"project_id": 1, "scope": "team"}
        )
        self.assertEqual(response.status_code, 200)
        [reminder] = response.json()
        self.assertEqual(reminder["audience"], "manager")
        self.assertEqual(reminder["task_id"], 2)
        self.assertIn("waiting for your review", reminder["content"])

    def test_read_project_returns_no_reminders(self):
        self.db.projects.get_unread_project_ids.return_value = []
        response = self.request(
            "GET", "/api/7/reminders", params={"project_id": 1, "scope": "self"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.db.tasks.get_project_tasks_for_reminders.assert_not_called()

    def test_mark_reminders_read_returns_204(self):
        response = self.request("POST", "/api/7/projects/1/reminders/read")
        self.assertEqual(response.status_code, 204)
        self.db.projects.mark_project_reminders_read.assert_called_once_with(
            user_id=7, project_id=1
        )


class ReminderLogicTests(unittest.TestCase):
    def test_windows_and_audience(self):
        self.assertEqual(MEMBER_WINDOW, ("pending-accept", "to-do", "on-going"))
        self.assertEqual(MANAGER_WINDOW, ("in-review",))
        self.assertEqual(audience_for("self"), "member")
        self.assertEqual(audience_for("team"), "manager")

    def test_message_and_reason_follow_the_audience(self):
        row = ReminderTaskRow(**task_row())
        content, reason = reminder_message(row, "member")
        self.assertIn("No activity detected", content)
        self.assertEqual(reason, "Activity check-in")

        content, reason = reminder_message(row, "manager")
        self.assertIn("waiting for your review", content)
        self.assertEqual(reason, "Review pending")


if __name__ == "__main__":
    unittest.main()
