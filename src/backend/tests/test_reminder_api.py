"""Proactive Notification HTTP & service contract tests (UC 2.13).

The payloads mirror what the web client already asserts in
src/frontend/src/services/api/reminders.test.ts, so a change that breaks the frontend
breaks a test here first.
"""

import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.reminder_router import get_reminder_service, router
from app.services.reminder_services import (
    RESEND_AFTER,
    ReminderError,
    ReminderService,
    SnoozeRegistry,
)


NOW = datetime(2026, 11, 23, 9, 0, tzinfo=timezone.utc)


def task_payload(**updates):
    result = {
        "id": 104,
        "title": "Review prototype",
        "description": "Check the interactive HTML draft and leave comments.",
        "status": "to-do",
        "assigned_time": "2026-11-23T07:00:00Z",
        "due_date": "2026-11-25T17:00:00+07:00",
    }
    result.update(updates)
    return result


def reminder_payload(**updates):
    """A row as the repository is expected to hand it over.

    Deliberately omits the columns [Reminder] does not have yet, so the tests prove the
    service derives them.
    """
    result = {
        "id": 12,
        "user_id": 7,
        "project_id": 1,
        "task_id": 104,
        "content": 'No activity detected on "Review prototype" since it was assigned.',
        "reason": "Inactivity check-in",
        "response": None,
        "date": "2026-11-23T09:00:00Z",
        "task": task_payload(),
    }
    task = updates.pop("task", None)
    result.update(updates)
    if task is not None:
        result["task"] = task
    return result


class ReminderApiTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.list_pending.return_value = [reminder_payload()]
        self.backend.get.return_value = reminder_payload()
        self.backend.record_response.return_value = reminder_payload(response="Yes")
        self.backend.promote_task.return_value = "on-going"
        self.backend.managed_member_ids.return_value = [7, 8]

        self.service = ReminderService(
            self.backend, clock=lambda: NOW, registry=SnoozeRegistry()
        )
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_reminder_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    # ---------- GET /{user_id}/reminders ----------

    def test_lists_pending_reminders_with_derived_fields(self):
        response = self.client.get("/api/7/reminders")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body), 1)
        reminder = body[0]
        self.assertEqual(reminder["id"], 12)
        self.assertEqual(reminder["user_id"], 7)
        self.assertEqual(reminder["project_id"], 1)
        self.assertIsNone(reminder["response"])
        # Derived because [Reminder] has no column for them.
        self.assertEqual(reminder["attempt"], 1)
        self.assertIsNone(reminder["next_reminder_at"])
        self.assertIsNone(reminder["snoozed_until"])
        self.assertEqual(reminder["delivered_to"], ["app"])
        # The client dereferences the nested task unconditionally.
        self.assertEqual(reminder["task"]["id"], 104)
        self.assertEqual(reminder["task"]["status"], "to-do")

    def test_stored_values_win_over_derived_ones(self):
        self.backend.list_pending.return_value = [
            reminder_payload(
                attempt=3,
                next_reminder_at="2026-11-23T11:00:00Z",
                delivered_to=["app", "discord"],
            )
        ]

        reminder = self.client.get("/api/7/reminders").json()[0]

        self.assertEqual(reminder["attempt"], 3)
        self.assertEqual(reminder["delivered_to"], ["app", "discord"])
        self.assertTrue(reminder["next_reminder_at"].startswith("2026-11-23T11:00:00"))

    def test_passes_project_scope_to_the_backend(self):
        self.client.get("/api/7/reminders", params={"project_id": 1, "scope": "self"})

        self.backend.list_pending.assert_called_once_with(7, 1, None)

    def test_answered_reminders_are_history(self):
        self.backend.list_pending.return_value = [
            reminder_payload(),
            reminder_payload(id=13, response="Yes"),
        ]

        body = self.client.get("/api/7/reminders").json()

        self.assertEqual([item["id"] for item in body], [12])

    def test_returns_newest_first(self):
        self.backend.list_pending.return_value = [
            reminder_payload(id=12, date="2026-11-21T09:00:00Z"),
            reminder_payload(id=14, date="2026-11-23T09:00:00Z"),
            reminder_payload(id=13, date="2026-11-22T09:00:00Z"),
        ]

        body = self.client.get("/api/7/reminders").json()

        self.assertEqual([item["id"] for item in body], [14, 13, 12])

    def test_team_scope_reads_the_managed_members(self):
        self.client.get("/api/7/reminders", params={"scope": "team"})

        self.backend.managed_member_ids.assert_called_once_with(7, None)
        self.backend.list_pending.assert_called_once_with(7, None, [7, 8])

    def test_team_scope_without_a_managed_project_is_forbidden(self):
        self.backend.managed_member_ids.return_value = None

        response = self.client.get("/api/7/reminders", params={"scope": "team"})

        self.assertEqual(response.status_code, 403)
        self.backend.list_pending.assert_not_called()

    def test_rejects_a_reminder_from_another_project(self):
        self.backend.list_pending.return_value = [reminder_payload(project_id=2)]

        response = self.client.get("/api/7/reminders", params={"project_id": 1})

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json(), {"detail": "Reminder service returned an invalid result."})

    def test_rejects_a_reminder_without_its_task(self):
        payload = reminder_payload()
        payload.pop("task")
        self.backend.list_pending.return_value = [payload]

        self.assertEqual(self.client.get("/api/7/reminders").status_code, 502)

    def test_rejects_an_unknown_scope(self):
        response = self.client.get("/api/7/reminders", params={"scope": "everyone"})

        self.assertEqual(response.status_code, 422)

    # ---------- POST /reminders/{id}/respond ----------

    def test_yes_promotes_the_task(self):
        response = self.client.post(
            "/api/reminders/12/respond", json={"response": "Yes", "note": None}
        )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["task_status"], "on-going")
        self.assertEqual(body["reminder"]["response"], "Yes")
        # The client reads the status off the nested task as well.
        self.assertEqual(body["reminder"]["task"]["status"], "on-going")
        self.assertIsNone(body["reminder"]["next_reminder_at"])
        self.backend.record_response.assert_called_once_with(12, "Yes", None)
        self.backend.promote_task.assert_called_once_with(104)

    def test_keeps_the_members_note(self):
        self.backend.record_response.return_value = reminder_payload(response="No")

        response = self.client.post(
            "/api/reminders/12/respond",
            json={"response": "No", "note": "waiting on design"},
        )

        self.assertEqual(response.status_code, 200)
        self.backend.record_response.assert_called_once_with(12, "No", "waiting on design")

    def test_no_leaves_the_task_alone_and_expects_another_prompt(self):
        self.backend.record_response.return_value = reminder_payload(response="No")

        body = self.client.post("/api/reminders/12/respond", json={"response": "No"}).json()

        self.assertEqual(body["task_status"], "to-do")
        self.assertEqual(body["reminder"]["attempt"], 2)
        self.assertEqual(
            body["reminder"]["next_reminder_at"],
            (NOW + RESEND_AFTER).isoformat().replace("+00:00", "Z"),
        )
        self.backend.promote_task.assert_not_called()

    def test_a_failed_promotion_still_records_the_answer(self):
        self.backend.promote_task.side_effect = RuntimeError("trigger rejected the move")

        response = self.client.post("/api/reminders/12/respond", json={"response": "Yes"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["task_status"], "to-do")

    def test_a_task_that_moved_on_reports_its_real_status(self):
        self.backend.promote_task.return_value = "in-review"

        body = self.client.post("/api/reminders/12/respond", json={"response": "Yes"}).json()

        self.assertEqual(body["task_status"], "in-review")

    def test_an_unknown_promotion_status_is_not_trusted(self):
        self.backend.promote_task.return_value = "whatever"

        body = self.client.post("/api/reminders/12/respond", json={"response": "Yes"}).json()

        self.assertEqual(body["task_status"], "to-do")

    def test_answering_twice_is_a_conflict(self):
        self.backend.get.return_value = reminder_payload(response="Yes")

        response = self.client.post("/api/reminders/12/respond", json={"response": "Yes"})

        self.assertEqual(response.status_code, 409)
        self.backend.record_response.assert_not_called()

    def test_an_unknown_reminder_is_not_found(self):
        self.backend.get.return_value = None

        response = self.client.post("/api/reminders/12/respond", json={"response": "Yes"})

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Reminder not found."})

    def test_rejects_invalid_answers(self):
        cases = [
            {"response": "Maybe"},
            {"response": "yes"},
            {"response": "Yes", "snoozed": True},
            {"note": "no answer"},
            {},
        ]
        for body in cases:
            with self.subTest(body=body):
                response = self.client.post("/api/reminders/12/respond", json=body)
                self.assertEqual(response.status_code, 422)
        self.backend.record_response.assert_not_called()

    def test_rejects_a_mismatched_recorded_answer(self):
        self.backend.record_response.return_value = reminder_payload(id=99, response="Yes")

        response = self.client.post("/api/reminders/12/respond", json={"response": "Yes"})

        self.assertEqual(response.status_code, 502)

    # ---------- POST /reminders/{id}/snooze ----------

    def test_snooze_returns_the_reminder_itself(self):
        response = self.client.post("/api/reminders/12/snooze", json={"minutes": 30})

        self.assertEqual(response.status_code, 200)
        body = response.json()
        # A bare reminder, not wrapped: the client reads it directly.
        self.assertEqual(body["id"], 12)
        self.assertIsNone(body["response"])
        until = (NOW + timedelta(minutes=30)).isoformat().replace("+00:00", "Z")
        self.assertEqual(body["snoozed_until"], until)
        self.assertEqual(body["next_reminder_at"], until)
        self.backend.record_response.assert_not_called()

    def test_snooze_defaults_to_thirty_minutes(self):
        body = self.client.post("/api/reminders/12/snooze", json={}).json()

        self.assertEqual(
            body["snoozed_until"],
            (NOW + timedelta(minutes=30)).isoformat().replace("+00:00", "Z"),
        )

    def test_a_snoozed_reminder_drops_out_of_the_list(self):
        self.client.post("/api/reminders/12/snooze", json={"minutes": 30})

        self.assertEqual(self.client.get("/api/7/reminders").json(), [])

    def test_a_snooze_that_has_passed_is_pending_again(self):
        self.client.post("/api/reminders/12/snooze", json={"minutes": 30})
        self.service.clock = lambda: NOW + timedelta(minutes=31)

        body = self.client.get("/api/7/reminders").json()

        self.assertEqual([item["id"] for item in body], [12])

    def test_rejects_a_snooze_outside_the_allowed_range(self):
        for minutes in (0, 4, 1441, 5000):
            with self.subTest(minutes=minutes):
                response = self.client.post(
                    "/api/reminders/12/snooze", json={"minutes": minutes}
                )
                self.assertEqual(response.status_code, 422)

    def test_snoozing_an_answered_reminder_is_a_conflict(self):
        self.backend.get.return_value = reminder_payload(response="No")

        response = self.client.post("/api/reminders/12/snooze", json={"minutes": 30})

        self.assertEqual(response.status_code, 409)

    # ---------- wiring ----------

    def test_without_a_repository_every_route_is_unavailable(self):
        self.app.dependency_overrides[get_reminder_service] = lambda: ReminderService()

        for method, path, body in (
            ("get", "/api/7/reminders", None),
            ("post", "/api/reminders/12/respond", {"response": "Yes"}),
            ("post", "/api/reminders/12/snooze", {"minutes": 30}),
        ):
            with self.subTest(path=path):
                call = getattr(self.client, method)
                response = call(path) if body is None else call(path, json=body)
                self.assertEqual(response.status_code, 503)
                self.assertEqual(
                    response.json(), {"detail": "Reminder service is not connected."}
                )

    def test_a_backend_failure_does_not_leak_internals(self):
        self.backend.list_pending.side_effect = RuntimeError(
            "login failed for private connection string"
        )

        with self.assertLogs("app.routers.reminder_router", level="ERROR"):
            response = self.client.get("/api/7/reminders")

        self.assertEqual(response.status_code, 500)
        self.assertNotIn("private connection string", response.text)

    def test_a_known_backend_error_keeps_its_status(self):
        self.backend.list_pending.side_effect = ReminderError(503, "Database is unavailable.")

        response = self.client.get("/api/7/reminders")

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"detail": "Database is unavailable."})

    def test_rejects_non_positive_ids(self):
        self.assertEqual(self.client.get("/api/0/reminders").status_code, 422)
        self.assertEqual(
            self.client.post("/api/reminders/0/snooze", json={"minutes": 30}).status_code, 422
        )

    def test_publishes_the_contract_paths(self):
        paths = self.client.get("/openapi.json").json()["paths"]

        self.assertIn("get", paths["/api/{user_id}/reminders"])
        self.assertIn("post", paths["/api/reminders/{reminder_id}/respond"])
        self.assertIn("post", paths["/api/reminders/{reminder_id}/snooze"])


if __name__ == "__main__":
    unittest.main()
