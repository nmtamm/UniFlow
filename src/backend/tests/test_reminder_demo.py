"""The in-memory demo data behaves like the contract, so manual testing is honest."""

import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.reminder_router import get_reminder_service, router
from app.services.reminder_fixtures import DemoReminderBackend
from app.services.reminder_services import ReminderService, ReminderSettingsRegistry


USER = 7


class ReminderDemoDataTests(unittest.TestCase):
    def setUp(self):
        self.service = ReminderService(
            DemoReminderBackend(), registry=ReminderSettingsRegistry()
        )
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_reminder_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def pending(self, **params):
        response = self.client.get(f"/api/{USER}/reminders", params=params or None)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_seeds_the_member_window_for_any_account(self):
        for user_id in (USER, 42):
            with self.subTest(user_id=user_id):
                body = self.client.get(f"/api/{user_id}/reminders").json()
                self.assertTrue(body)
                self.assertTrue(all(item["user_id"] == user_id for item in body))
                self.assertTrue(all(item["audience"] == "member" for item in body))

    def test_the_member_window_covers_the_three_statuses(self):
        statuses = {item["task"]["status"] for item in self.pending()}
        self.assertEqual(statuses, {"to-do", "on-going"})
        # 'rework-requested' is seeded too, but its parent is hidden behind the open
        # rework task, which is the point of the dedup rule.
        self.assertTrue(
            any("Rework task from task" in item["task"]["title"] for item in self.pending())
        )

    def test_your_own_submitted_task_is_in_the_review_window_only(self):
        submitted = "Split the board into one column per status"
        mine = [item["task"]["title"] for item in self.pending()]
        self.assertNotIn(submitted, mine)

        review = self.pending(scope="team")
        waiting = next(item for item in review if item["task"]["title"] == submitted)
        self.assertEqual(waiting["user_id"], USER)
        self.assertEqual(waiting["audience"], "manager")

    def test_the_review_queue_also_holds_teammates_work(self):
        review = self.pending(scope="team")
        self.assertTrue(any(item["user_id"] != USER for item in review))
        self.assertTrue(all(item["task"]["status"] == "in-review" for item in review))

    def test_the_cadence_differs_per_project_so_the_prompt_reads_differently(self):
        self.assertEqual(
            self.client.get(f"/api/{USER}/projects/1/reminder-settings").json()[
                "interval_minutes"
            ],
            1440,
        )
        self.assertEqual(
            self.client.get(f"/api/{USER}/projects/2/reminder-settings").json()[
                "interval_minutes"
            ],
            90,
        )

    def test_a_no_turns_the_prompt_into_a_later_attempt(self):
        first = next(
            item
            for item in self.pending()
            if item["task"]["status"] == "to-do" and item["attempt"] == 1
        )

        self.client.post(
            f"/api/{USER}/reminders/{first['task_id']}/respond",
            json={"response": "No", "note": "blocked on the trigger decision"},
        )

        again = next(
            item for item in self.pending() if item["task_id"] == first["task_id"]
        )
        self.assertEqual(again["attempt"], 2)

    def test_a_reworked_parent_stays_quiet(self):
        titles = [item["task"]["title"] for item in self.pending()]
        self.assertNotIn("Finalize the API contract", titles)

    def test_the_first_prompt_derives_its_fields_and_a_resent_one_keeps_its_own(self):
        pending = self.pending()
        by_title = {item["task"]["title"]: item for item in pending}

        # Seeded as a re-sent prompt that the bots already delivered.
        resent = by_title["Wire the reminder cadence dialog"]
        self.assertEqual(resent["attempt"], 2)
        delivered = by_title["Review interactive prototype HTML draft"]["delivered_to"]
        self.assertEqual(delivered, ["app", "discord"])

        # Seeded with none of that, so the service derives it.
        fresh = by_title["Rework task from task Finalize the API contract"]
        self.assertEqual(fresh["attempt"], 1)
        self.assertEqual(fresh["delivered_to"], ["app"])
        self.assertTrue(all(item["next_reminder_at"] for item in pending))

    def test_every_reminder_carries_its_task(self):
        for item in self.pending():
            self.assertIn(item["task"]["status"], ("to-do", "on-going", "rework-requested"))
            self.assertTrue(item["task"]["title"])
            self.assertTrue(item["task"]["due_date"])
            self.assertEqual(item["task_id"], item["task"]["id"])

    def test_answering_yes_promotes_the_task_and_closes_the_prompt(self):
        reminder = next(
            item for item in self.pending() if item["task"]["status"] == "to-do"
        )

        answer = self.client.post(
            f"/api/{USER}/reminders/{reminder['task_id']}/respond",
            json={"response": "Yes", "note": None},
        )

        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.json()["task_status"], "on-going")
        still_to_do = [
            item["task_id"]
            for item in self.pending()
            if item["task"]["status"] == "to-do"
        ]
        self.assertNotIn(reminder["task_id"], still_to_do)

    def test_answering_no_keeps_the_task_where_it_is(self):
        reminder = next(
            item for item in self.pending() if item["task"]["status"] == "to-do"
        )

        answer = self.client.post(
            f"/api/{USER}/reminders/{reminder['task_id']}/respond",
            json={"response": "No", "note": "waiting on the design review"},
        )

        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.json()["task_status"], "to-do")
        self.assertIn(reminder["task_id"], [item["task_id"] for item in self.pending()])

    def test_the_review_window_is_the_managers_own_scope(self):
        team = self.pending(scope="team")

        self.assertTrue(team)
        self.assertTrue(all(item["audience"] == "manager" for item in team))
        self.assertTrue(all(item["task"]["status"] == "in-review" for item in team))

    def test_a_review_reminder_cannot_be_answered(self):
        reminder = self.pending(scope="team")[0]

        answer = self.client.post(
            f"/api/{USER}/reminders/{reminder['task_id']}/respond",
            json={"response": "Yes", "note": None},
        )

        self.assertEqual(answer.status_code, 403)

    def test_the_cadence_round_trips_and_keeps_its_floor(self):
        self.assertEqual(
            self.client.get(f"/api/{USER}/projects/1/reminder-settings").json()[
                "interval_minutes"
            ],
            1440,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/{USER}/projects/1/reminder-settings",
                json={"interval_minutes": 45},
            ).json()["interval_minutes"],
            45,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/{USER}/projects/1/reminder-settings",
                json={"interval_minutes": 10},
            ).status_code,
            422,
        )

    def test_each_project_scope_gets_its_own_reminders(self):
        """Whichever project the UI has in scope shows data, and projects stay separate."""
        first = self.pending(project_id=1)
        second = self.pending(project_id=2)

        self.assertTrue(first)
        self.assertTrue(second)
        self.assertTrue(all(item["project_id"] == 1 for item in first))
        self.assertTrue(all(item["project_id"] == 2 for item in second))
        self.assertFalse(
            {item["task_id"] for item in first} & {item["task_id"] for item in second}
        )


if __name__ == "__main__":
    unittest.main()
