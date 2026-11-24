"""The in-memory demo reminders behave like the contract, so manual testing is honest."""

import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.reminder_router import get_reminder_service, router
from app.services.reminder_fixtures import DemoReminderBackend
from app.services.reminder_services import ReminderService, SnoozeRegistry


USER = 7


class ReminderDemoDataTests(unittest.TestCase):
    def setUp(self):
        self.service = ReminderService(DemoReminderBackend(), registry=SnoozeRegistry())
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_reminder_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def pending(self, **params):
        response = self.client.get(f"/api/{USER}/reminders", params=params or None)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_seeds_two_pending_reminders_for_any_account(self):
        for user_id in (USER, 42):
            with self.subTest(user_id=user_id):
                body = self.client.get(f"/api/{user_id}/reminders").json()
                self.assertEqual(len(body), 2)
                self.assertTrue(all(item["user_id"] == user_id for item in body))

    def test_the_first_prompt_has_derived_fields_and_the_resent_one_has_stored_ones(self):
        by_attempt = {item["attempt"]: item for item in self.pending()}

        self.assertEqual(sorted(by_attempt), [1, 2])
        self.assertEqual(by_attempt[1]["delivered_to"], ["app"])
        self.assertIsNone(by_attempt[1]["next_reminder_at"])
        self.assertEqual(by_attempt[2]["delivered_to"], ["app", "telegram"])
        self.assertIsNotNone(by_attempt[2]["next_reminder_at"])

    def test_every_reminder_carries_its_task(self):
        for item in self.pending():
            self.assertEqual(item["task"]["status"], "to-do")
            self.assertTrue(item["task"]["title"])
            self.assertTrue(item["task"]["due_date"])

    def test_the_answered_reminder_is_history(self):
        answered = [item for item in self.pending() if item["response"] is not None]

        self.assertEqual(answered, [])

    def test_answering_yes_promotes_the_task_and_closes_the_prompt(self):
        reminder = self.pending()[0]

        answer = self.client.post(
            f"/api/reminders/{reminder['id']}/respond", json={"response": "Yes", "note": None}
        )

        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.json()["task_status"], "on-going")
        self.assertNotIn(reminder["id"], [item["id"] for item in self.pending()])

    def test_answering_blocked_keeps_the_reminder_open_as_a_later_attempt(self):
        reminder = next(item for item in self.pending() if item["attempt"] == 1)

        answer = self.client.post(
            f"/api/reminders/{reminder['id']}/respond",
            json={"response": "No", "note": "waiting on the design review"},
        )

        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.json()["task_status"], "to-do")
        self.assertEqual(answer.json()["reminder"]["attempt"], 2)

    def test_answering_the_same_reminder_twice_is_a_conflict(self):
        reminder = self.pending()[0]
        self.client.post(f"/api/reminders/{reminder['id']}/respond", json={"response": "Yes"})

        again = self.client.post(
            f"/api/reminders/{reminder['id']}/respond", json={"response": "Yes"}
        )

        self.assertEqual(again.status_code, 409)

    def test_snoozing_hides_the_reminder_without_answering_it(self):
        reminder = self.pending()[0]

        snoozed = self.client.post(
            f"/api/reminders/{reminder['id']}/snooze", json={"minutes": 30}
        )

        self.assertEqual(snoozed.status_code, 200)
        self.assertIsNone(snoozed.json()["response"])
        self.assertIsNotNone(snoozed.json()["snoozed_until"])
        self.assertNotIn(reminder["id"], [item["id"] for item in self.pending()])

    def test_team_scope_shows_a_teammates_reminder(self):
        own = {item["id"] for item in self.pending()}

        team = {item["id"] for item in self.pending(scope="team")}

        self.assertTrue(team > own)
        self.assertTrue(
            any(item["user_id"] != USER for item in self.pending(scope="team"))
        )

    def test_each_project_scope_gets_its_own_reminders(self):
        """Whichever project the UI has in scope shows data, and projects stay separate."""
        first = self.pending(project_id=1)
        second = self.pending(project_id=2)

        self.assertEqual(len(first), 2)
        self.assertEqual(len(second), 2)
        self.assertTrue(all(item["project_id"] == 1 for item in first))
        self.assertTrue(all(item["project_id"] == 2 for item in second))
        self.assertFalse({item["id"] for item in first} & {item["id"] for item in second})


if __name__ == "__main__":
    unittest.main()
