"""Proactive Notification HTTP & service contract tests (UC 2.13).

The payloads mirror what the web client already asserts in
src/frontend/src/services/api/reminders.test.ts, so a change that breaks the frontend
breaks a test here first.

A reminder is derived from a task row, not read from a [Reminder] table: the rows below
are plain [Task] columns, and the tests prove the service composes the rest.
"""

import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.reminder_router import get_reminder_service, router
from app.schemas.reminder import DEFAULT_INTERVAL_MINUTES
from app.services.reminder_services import (
    MANAGER_WINDOW,
    MEMBER_WINDOW,
    ReminderError,
    ReminderService,
    ReminderSettingsRegistry,
    drop_reworked_parents,
    ReminderTaskRow,
)


NOW = datetime(2026, 11, 23, 9, 0, tzinfo=timezone.utc)


def moment(value: str) -> datetime:
    """Read a timestamp back out of a response, whichever offset spelling it used."""
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def task_row(**updates):
    """A task row as the repository is expected to hand it over.

    Deliberately omits `attempt`, `delivered_to` and `last_reminded_at`, which have no
    storage until the scheduler exists, so the tests prove the service derives them.
    """
    result = {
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
    result.update(updates)
    return result


class ReminderApiTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.tasks_awaiting.return_value = [task_row()]
        self.backend.get_task.return_value = task_row()
        self.backend.promote_task.return_value = "on-going"
        self.backend.managed_project_ids.return_value = [1, 2]
        self.backend.project_reminder_settings.return_value = None
        self.backend.save_project_reminder_settings.return_value = None
        self.backend.record_block.return_value = None

        self.service = ReminderService(
            self.backend, clock=lambda: NOW, registry=ReminderSettingsRegistry()
        )
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_reminder_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    # ---------- listing ----------

    def test_lists_the_members_own_reminders(self):
        response = self.client.get("/api/7/reminders")
        self.assertEqual(response.status_code, 200)
        [reminder] = response.json()
        self.assertEqual(reminder["task_id"], 104)
        self.assertEqual(reminder["audience"], "member")
        self.assertEqual(reminder["user_id"], 7)
        self.assertEqual(reminder["task"]["status"], "to-do")
        self.assertIn("Review prototype", reminder["content"])
        # Derived, since nothing stores them yet.
        self.assertEqual(reminder["attempt"], 1)
        self.assertEqual(reminder["delivered_to"], ["app"])
        self.assertNotIn("id", reminder)
        self.assertNotIn("response", reminder)

    def test_the_member_window_is_the_three_statuses_before_in_review(self):
        self.assertEqual(MEMBER_WINDOW, ("to-do", "on-going", "rework-requested"))
        self.assertEqual(MANAGER_WINDOW, ("in-review",))

    def test_a_task_outside_the_window_is_not_reminded_about(self):
        self.backend.tasks_awaiting.return_value = [
            task_row(status="in-review"),
            task_row(id=105, status="on-going"),
        ]
        reminders = self.client.get("/api/7/reminders").json()
        self.assertEqual([item["task_id"] for item in reminders], [105])

    def test_a_rework-requested_task_reminds_the_member(self):
        self.backend.tasks_awaiting.return_value = [task_row(status="rework-requested")]
        [reminder] = self.client.get("/api/7/reminders").json()
        self.assertEqual(reminder["audience"], "member")
        self.assertIn("sent back for rework", reminder["content"])

    def test_the_deadline_does_not_decide_anything(self):
        """Overdue and not-yet-due tasks produce the same reminder."""
        self.backend.tasks_awaiting.return_value = [
            task_row(due_date="2020-01-01T00:00:00Z"),
            task_row(id=105, due_date="2099-01-01T00:00:00Z"),
        ]
        reminders = self.client.get("/api/7/reminders").json()
        self.assertEqual(sorted(item["task_id"] for item in reminders), [104, 105])

    def test_a_reworked_parent_stays_quiet_while_its_rework_task_is_open(self):
        self.backend.tasks_awaiting.return_value = [
            task_row(id=104, status="rework-requested"),
            task_row(id=105, status="to-do", parent_task_id=104),
        ]
        reminders = self.client.get("/api/7/reminders").json()
        self.assertEqual([item["task_id"] for item in reminders], [105])

    def test_the_manager_window_lists_tasks_awaiting_review(self):
        self.backend.tasks_awaiting.return_value = [task_row(status="in-review")]
        [reminder] = self.client.get("/api/7/reminders?scope=team").json()
        self.assertEqual(reminder["audience"], "manager")
        self.assertIn("waiting for your review", reminder["content"])
        self.assertEqual(reminder["reason"], "Review pending")
        self.backend.tasks_awaiting.assert_called_once_with("manager", 7, None, [1, 2])

    def test_team_scope_without_a_managed_project_is_forbidden(self):
        self.backend.managed_project_ids.return_value = []
        response = self.client.get("/api/7/reminders?scope=team")
        self.assertEqual(response.status_code, 403)

    def test_next_reminder_at_follows_the_projects_cadence(self):
        [reminder] = self.client.get("/api/7/reminders").json()
        expected = NOW + timedelta(minutes=DEFAULT_INTERVAL_MINUTES)
        self.assertEqual(moment(reminder["next_reminder_at"]), expected)

    def test_a_stored_cadence_wins_over_the_default(self):
        self.backend.project_reminder_settings.return_value = {
            "interval_minutes": 90,
            "latest_reminder_time": "2026-11-23T08:00:00Z",
        }
        [reminder] = self.client.get("/api/7/reminders").json()
        self.assertEqual(
            moment(reminder["next_reminder_at"]),
            datetime(2026, 11, 23, 9, 30, tzinfo=timezone.utc),
        )

    def test_a_row_from_the_wrong_project_is_an_integration_failure(self):
        self.backend.tasks_awaiting.return_value = [task_row(project_id=2)]
        response = self.client.get("/api/7/reminders?project_id=1")
        self.assertEqual(response.status_code, 502)

    def test_a_malformed_row_is_an_integration_failure(self):
        self.backend.tasks_awaiting.return_value = [{"id": 104}]
        self.assertEqual(self.client.get("/api/7/reminders").status_code, 502)

    def test_an_unavailable_database_surfaces_as_503(self):
        self.backend.tasks_awaiting.side_effect = ReminderError(503, "Database is down.")
        self.assertEqual(self.client.get("/api/7/reminders").status_code, 503)

    def test_without_a_backend_every_route_answers_503(self):
        self.app.dependency_overrides[get_reminder_service] = lambda: ReminderService()
        self.assertEqual(self.client.get("/api/7/reminders").status_code, 503)

    # ---------- answering ----------

    def test_yes_promotes_the_task(self):
        response = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Yes", "note": None}
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["task_status"], "on-going")
        self.assertEqual(body["reminder"]["task"]["status"], "on-going")
        self.backend.promote_task.assert_called_once_with(104)

    def test_yes_on_a_task_that_is_already_moving_promotes_nothing(self):
        self.backend.get_task.return_value = task_row(status="on-going")
        body = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Yes", "note": None}
        ).json()
        self.assertEqual(body["task_status"], "on-going")
        self.backend.promote_task.assert_not_called()

    def test_a_rejected_promotion_still_records_the_answer(self):
        self.backend.promote_task.return_value = "in-review"
        body = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Yes", "note": None}
        ).json()
        self.assertEqual(body["task_status"], "in-review")

    def test_no_records_a_block_and_leaves_the_task_alone(self):
        response = self.client.post(
            "/api/7/reminders/104/respond",
            json={"response": "No", "note": "Waiting on the design system"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["task_status"], "to-do")
        self.backend.record_block.assert_called_once_with(
            104, 7, "Waiting on the design system"
        )
        self.backend.promote_task.assert_not_called()

    def test_only_the_assignee_may_answer(self):
        response = self.client.post(
            "/api/8/reminders/104/respond", json={"response": "Yes", "note": None}
        )
        self.assertEqual(response.status_code, 403)

    def test_a_review_reminder_is_not_answered_here(self):
        self.backend.get_task.return_value = task_row(status="in-review")
        response = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Yes", "note": None}
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("reviewing the task", response.json()["detail"])

    def test_a_task_that_already_moved_on_conflicts(self):
        self.backend.get_task.return_value = task_row(status="done")
        response = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Yes", "note": None}
        )
        self.assertEqual(response.status_code, 409)

    def test_an_unknown_task_is_404(self):
        self.backend.get_task.return_value = None
        response = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Yes", "note": None}
        )
        self.assertEqual(response.status_code, 404)

    def test_an_unknown_answer_is_rejected(self):
        response = self.client.post(
            "/api/7/reminders/104/respond", json={"response": "Maybe", "note": None}
        )
        self.assertEqual(response.status_code, 422)

    def test_unknown_fields_are_rejected(self):
        response = self.client.post(
            "/api/7/reminders/104/respond",
            json={"response": "Yes", "note": None, "snooze": 30},
        )
        self.assertEqual(response.status_code, 422)

    def test_the_snooze_route_is_gone(self):
        response = self.client.post("/api/reminders/104/snooze", json={"minutes": 30})
        self.assertEqual(response.status_code, 404)

    # ---------- cadence ----------

    def test_the_default_cadence_is_one_day(self):
        response = self.client.get("/api/7/projects/1/reminder-settings")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["interval_minutes"], 1440)
        self.assertIsNone(response.json()["latest_reminder_time"])

    def test_a_manager_sets_a_minute_accurate_cadence(self):
        response = self.client.patch(
            "/api/7/projects/1/reminder-settings", json={"interval_minutes": 91}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["interval_minutes"], 91)
        self.backend.save_project_reminder_settings.assert_called_once_with(1, 91)
        self.assertEqual(
            self.client.get("/api/7/projects/1/reminder-settings").json()[
                "interval_minutes"
            ],
            91,
        )

    def test_the_cadence_floor_is_thirty_minutes(self):
        self.assertEqual(
            self.client.patch(
                "/api/7/projects/1/reminder-settings", json={"interval_minutes": 29}
            ).status_code,
            422,
        )
        self.assertEqual(
            self.client.patch(
                "/api/7/projects/1/reminder-settings", json={"interval_minutes": 30}
            ).status_code,
            200,
        )

    def test_the_cadence_has_a_ceiling(self):
        self.assertEqual(
            self.client.patch(
                "/api/7/projects/1/reminder-settings", json={"interval_minutes": 43201}
            ).status_code,
            422,
        )

    def test_only_a_manager_changes_the_cadence(self):
        self.backend.managed_project_ids.return_value = [2]
        self.assertEqual(
            self.client.patch(
                "/api/7/projects/1/reminder-settings", json={"interval_minutes": 60}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.get("/api/7/projects/1/reminder-settings").status_code, 403
        )


class ReminderLogicTests(unittest.TestCase):
    """The pure helpers, without a backend."""

    def rows(self, *specs):
        return [
            ReminderTaskRow.model_validate(task_row(id=task_id, status=status, parent_task_id=parent))
            for task_id, status, parent in specs
        ]

    def test_drop_reworked_parents_keeps_a_lone_parent(self):
        rows = self.rows((104, "rework-requested", None))
        self.assertEqual([row.id for row in drop_reworked_parents(rows)], [104])

    def test_drop_reworked_parents_drops_the_parent_of_an_open_rework_task(self):
        rows = self.rows((104, "rework-requested", None), (105, "to-do", 104))
        self.assertEqual([row.id for row in drop_reworked_parents(rows)], [105])


if __name__ == "__main__":
    unittest.main()
