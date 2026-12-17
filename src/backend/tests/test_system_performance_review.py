"""Automated System Tests: Performance Review (end-to-end HTTP API + real local SQL Server)."""

import unittest
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database.database_connection import get_db_connection
from app.routers.performance_review_router import (
    get_performance_review_service,
    router as performance_review_router,
)
from app.services.performance_review.repository import PerformanceReviewRepository
from app.services.performance_review.service import PerformanceReviewService
from app.utils.auth_token import create_access_token


def _make_client() -> TestClient:
    app = FastAPI()
    app.include_router(performance_review_router, prefix="/api")
    app.dependency_overrides[get_performance_review_service] = (
        lambda: PerformanceReviewService(
            backend=PerformanceReviewRepository(connection_factory=get_db_connection)
        )
    )
    return TestClient(app)


LONG_REVIEW_MD = (
    "## Summary\n"
    "Delivered all sprint deliverables cleanly on schedule with thorough unit and integration test coverage."
)


class PerformanceReviewSystemTests(unittest.TestCase):
    """End-to-end tests for Performance Review lifecycle, RBAC, triggers, and export against UniFlowDB."""

    def setUp(self):
        self.conn = get_db_connection()
        if self.conn is None:
            self.skipTest("SQL Server connection unavailable")
        self.conn.autocommit = False
        self.client = _make_client()
        self.suffix = uuid4().hex[:8]
        cur = self.conn.cursor()

        # Seed isolated Manager + 2 Members
        self.user_ids: list[int] = []
        for label in ("mgr", "m1", "m2"):
            cur.execute(
                "INSERT INTO [User] ([user_name], [password], [fullname]) "
                "OUTPUT INSERTED.[id] VALUES (?, ?, ?)",
                (f"__sys_pr_{label}_{self.suffix}", "HashedPass123!", f"PR {label.upper()}"),
            )
            self.user_ids.append(int(cur.fetchone()[0]))
        self.mgr_id, self.m1_id, self.m2_id = self.user_ids

        # Seed isolated Project (trigger-safe OUTPUT INTO)
        cur.execute(
            "SET NOCOUNT ON; DECLARE @ids TABLE ([id] INT); "
            "INSERT INTO [Project] ([name], [server_id], [platform]) "
            "OUTPUT INSERTED.[id] INTO @ids VALUES (?, ?, ?); "
            "SELECT [id] FROM @ids;",
            (f"__sys_pr_proj_{self.suffix}", f"srv_pr_{self.suffix}", "Discord"),
        )
        self.project_id = int(cur.fetchone()[0])

        cur.execute(
            "INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id]) "
            "VALUES (?, ?, ?, 1), (?, ?, ?, 2), (?, ?, ?, 2)",
            (
                self.project_id, self.mgr_id, f"disc_pr_mgr_{self.suffix}",
                self.project_id, self.m1_id, f"disc_pr_m1_{self.suffix}",
                self.project_id, self.m2_id, f"disc_pr_m2_{self.suffix}",
            ),
        )

        # Seed completed official tasks within the review window for m1 and m2
        now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
        assigned_utc = now_utc - timedelta(days=10)
        due_utc = now_utc - timedelta(days=2)
        completed_utc = now_utc - timedelta(days=3)
        self.task_ids: dict[int, int] = {}
        for uid, title in ((self.m1_id, "M1 Core Task"), (self.m2_id, "M2 Core Task")):
            cur.execute(
                "SET NOCOUNT ON; DECLARE @t TABLE ([id] INT); "
                "INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], "
                "[complete_time], [status], [personal], [user_id], [project_id]) "
                "OUTPUT INSERTED.[id] INTO @t "
                "VALUES (?, 'Delivered feature', ?, ?, ?, 'done', 0, ?, ?); "
                "SELECT [id] FROM @t;",
                (title, assigned_utc, due_utc, completed_utc, uid, self.project_id),
            )
            self.task_ids[uid] = int(cur.fetchone()[0])

        self.conn.commit()

        self.mgr_headers = {"Authorization": f"Bearer {create_access_token(self.mgr_id)}"}
        self.m1_headers = {"Authorization": f"Bearer {create_access_token(self.m1_id)}"}
        self.m2_headers = {"Authorization": f"Bearer {create_access_token(self.m2_id)}"}

        today = date.today()
        self.start_date = (today - timedelta(days=20)).isoformat()
        self.end_date = today.isoformat()
        self.deadline_iso = (
            datetime.now(timezone.utc) + timedelta(days=3)
        ).replace(second=0, microsecond=0).isoformat()

    def tearDown(self):
        if getattr(self, "conn", None) is not None:
            try:
                cur = self.conn.cursor()
                cur.execute(
                    "DELETE FROM [Performance_Cycle_Reminder] WHERE [project_id] = ?",
                    (self.project_id,),
                )
                cur.execute(
                    "DELETE FROM [Performance_Cycle] WHERE [project_id] = ?",
                    (self.project_id,),
                )
                cur.execute(
                    "DELETE FROM [Notification_User] WHERE [notification_id] IN "
                    "(SELECT [id] FROM [Notification] WHERE [project_id] = ?)",
                    (self.project_id,),
                )
                cur.execute(
                    "DELETE FROM [Notification] WHERE [project_id] = ?",
                    (self.project_id,),
                )
                cur.execute("DELETE FROM [Task] WHERE [project_id] = ?", (self.project_id,))
                cur.execute(
                    "DELETE FROM [Project_Member] WHERE [project_id] = ?",
                    (self.project_id,),
                )
                cur.execute("DELETE FROM [Project] WHERE [id] = ?", (self.project_id,))
                cur.execute(
                    "DELETE FROM [User] WHERE [id] IN (?, ?, ?)",
                    (self.mgr_id, self.m1_id, self.m2_id),
                )
                self.conn.commit()
            finally:
                self.conn.close()

    def _create_cycle_payload(self, name: str):
        return {
            "name": name,
            "preset": "custom",
            "startDate": self.start_date,
            "endDate": self.end_date,
            "deadline": self.deadline_iso,
            "metrics": ["completion_rate", "on_time_rate", "calibrated_points"],
            "assignments": [
                {"revieweeId": str(self.m1_id), "peerIds": [str(self.m2_id)], "excluded": False},
                {"revieweeId": str(self.m2_id), "peerIds": [str(self.m1_id)], "excluded": False},
            ],
        }

    def test_e2e_full_cycle_lifecycle_create_peer_self_calibrate_complete_and_export(self):
        base = f"/api/projects/{self.project_id}/performance-cycles"

        # 1. Manager creates cycle -> 201 Created, peer_reviewing
        create_res = self.client.post(
            base,
            json=self._create_cycle_payload(f"SysTest Cycle {self.suffix}"),
            headers=self.mgr_headers,
        )
        self.assertEqual(create_res.status_code, 201, create_res.text)
        cycle = create_res.json()
        cycle_id = cycle["id"]
        self.assertEqual(cycle["status"], "peer_reviewing")

        # 2. List cycles includes the newly created cycle
        list_res = self.client.get(base, headers=self.mgr_headers)
        self.assertEqual(list_res.status_code, 200)
        self.assertIn(cycle_id, [c["id"] for c in list_res.json()])

        # 3. Tracking snapshot loads real SQL reviewees, tasks & peer assignments
        track_res = self.client.get(f"{base}/{cycle_id}/tracking", headers=self.mgr_headers)
        self.assertEqual(track_res.status_code, 200, track_res.text)
        reviewee_ids = {r["id"] for r in track_res.json()["reviewees"]}
        self.assertEqual(reviewee_ids, {str(self.m1_id), str(self.m2_id)})

        # 4. Manager sends reminder -> inserts Performance_Cycle_Reminder & triggers Notification
        rem_res = self.client.post(
            f"{base}/{cycle_id}/reminders",
            json={
                "cycleId": cycle_id,
                "projectId": self.project_id,
                "scope": "all_pending",
                "targets": [
                    {"revieweeId": str(self.m1_id), "reviewerId": str(self.m1_id), "reviewType": "self"},
                ],
            },
            headers=self.mgr_headers,
        )
        self.assertEqual(rem_res.status_code, 200, rem_res.text)
        cur = self.conn.cursor()
        cur.execute(
            "SELECT COUNT(*) FROM [Notification] WHERE [project_id] = ? AND [event] = 'performance_review_reminder'",
            (self.project_id,),
        )
        self.assertGreaterEqual(cur.fetchone()[0], 1)

        # 5. Member m1 updates self task weight
        w_self = self.client.patch(
            f"{base}/{cycle_id}/reviewees/{self.m1_id}/weights",
            json={"taskId": self.task_ids[self.m1_id], "role": "self", "weight": "heavy"},
            headers=self.m1_headers,
        )
        self.assertEqual(w_self.status_code, 200, w_self.text)

        # 6. m1 and m2 submit self-reviews and peer-reviews
        for headers, target_id, kind in (
            (self.m1_headers, self.m1_id, "self"),
            (self.m1_headers, self.m2_id, "peer"),
            (self.m2_headers, self.m2_id, "self"),
            (self.m2_headers, self.m1_id, "peer"),
        ):
            r = self.client.put(
                f"{base}/{cycle_id}/reviews/{kind}",
                json={
                    "targetUserId": str(target_id),
                    "kind": kind,
                    "markdown": LONG_REVIEW_MD,
                    "submit": True,
                },
                headers=headers,
            )
            self.assertEqual(r.status_code, 200, r.text)

        # 7. Transition to manager_reviewing via skip-pending (or already transitioned when all submitted)
        skip_res = self.client.post(
            f"{base}/{cycle_id}/skip-pending",
            json={"reviewerIds": []},
            headers=self.mgr_headers,
        )
        self.assertIn(skip_res.status_code, (200, 409), skip_res.text)

        cur.execute("SELECT [status] FROM [Performance_Cycle] WHERE [id] = ?", (cycle_id,))
        self.assertEqual(cur.fetchone()[0], "manager_reviewing")

        # 8. Manager calibrates task weight, saves draft, and publishes final reviews for m1 & m2
        w_mgr = self.client.patch(
            f"{base}/{cycle_id}/reviewees/{self.m1_id}/weights",
            json={"taskId": self.task_ids[self.m1_id], "role": "manager", "weight": "normal"},
            headers=self.mgr_headers,
        )
        self.assertEqual(w_mgr.status_code, 200, w_mgr.text)

        draft_res = self.client.put(
            f"{base}/{cycle_id}/reviewees/{self.m1_id}/draft",
            json={"markdown": "Draft manager notes in progress..."},
            headers=self.mgr_headers,
        )
        self.assertEqual(draft_res.status_code, 200, draft_res.text)

        for uid, rating in ((self.m1_id, 5), (self.m2_id, 4)):
            pub_res = self.client.post(
                f"{base}/{cycle_id}/reviewees/{uid}/publish",
                json={"rating": rating, "markdown": LONG_REVIEW_MD},
                headers=self.mgr_headers,
            )
            self.assertEqual(pub_res.status_code, 200, pub_res.text)

        # 9. Manager completes cycle -> completed in DB
        comp_res = self.client.post(f"{base}/{cycle_id}/complete", headers=self.mgr_headers)
        self.assertEqual(comp_res.status_code, 200, comp_res.text)
        self.assertEqual(comp_res.json()["status"], "completed")

        cur.execute("SELECT [status] FROM [Performance_Cycle] WHERE [id] = ?", (cycle_id,))
        self.assertEqual(cur.fetchone()[0], "completed")

        # 10. Export final report: Member gets 403 (Manager-only), Manager gets Markdown and PDF
        exp_member = self.client.get(
            f"{base}/{cycle_id}/reviewees/{self.m1_id}/export",
            params={"format": "markdown"},
            headers=self.m1_headers,
        )
        self.assertEqual(exp_member.status_code, 403)

        exp_md = self.client.get(
            f"{base}/{cycle_id}/reviewees/{self.m1_id}/export",
            params={"format": "markdown"},
            headers=self.mgr_headers,
        )
        self.assertEqual(exp_md.status_code, 200)
        self.assertGreater(len(exp_md.content), 20)

        exp_pdf = self.client.get(
            f"{base}/{cycle_id}/reviewees/{self.m1_id}/export",
            params={"format": "pdf"},
            headers=self.mgr_headers,
        )
        self.assertEqual(exp_pdf.status_code, 200)
        self.assertTrue(exp_pdf.content.startswith(b"%PDF"))

    def test_e2e_rbac_and_validation_boundaries(self):
        base = f"/api/projects/{self.project_id}/performance-cycles"

        # Non-manager cannot create cycle -> 403
        res_403 = self.client.post(
            base,
            json=self._create_cycle_payload(f"Unauthorized {self.suffix}"),
            headers=self.m1_headers,
        )
        self.assertEqual(res_403.status_code, 403)

        # Empty assignments -> 422
        bad_payload = self._create_cycle_payload("Empty")
        bad_payload["assignments"] = []
        res_empty = self.client.post(base, json=bad_payload, headers=self.mgr_headers)
        self.assertEqual(res_empty.status_code, 422)

        # Create valid cycle to test review validation & member restrictions
        cid = self.client.post(
            base,
            json=self._create_cycle_payload(f"Boundary {self.suffix}"),
            headers=self.mgr_headers,
        ).json()["id"]

        # Review shorter than 50 non-whitespace chars -> 422
        short_res = self.client.put(
            f"{base}/{cid}/reviews/self",
            json={
                "targetUserId": str(self.m1_id),
                "kind": "self",
                "markdown": "Too short.",
                "submit": True,
            },
            headers=self.m1_headers,
        )
        self.assertEqual(short_res.status_code, 422)

        # Member cannot delete cycle -> 403
        del_403 = self.client.delete(f"{base}/{cid}", headers=self.m1_headers)
        self.assertEqual(del_403.status_code, 403)

    def test_e2e_delete_cycle_cascades_dependent_records(self):
        base = f"/api/projects/{self.project_id}/performance-cycles"
        create_res = self.client.post(
            base,
            json=self._create_cycle_payload(f"DeleteMe {self.suffix}"),
            headers=self.mgr_headers,
        )
        self.assertEqual(create_res.status_code, 201)
        cid = create_res.json()["id"]

        del_res = self.client.delete(f"{base}/{cid}", headers=self.mgr_headers)
        self.assertEqual(del_res.status_code, 200)

        cur = self.conn.cursor()
        for table, col in (
            ("Performance_Cycle", "id"),
            ("Performance_Reviewee", "cycle_id"),
            ("Performance_Peer_Assignment", "cycle_id"),
        ):
            cur.execute(f"SELECT COUNT(*) FROM [{table}] WHERE [{col}] = ?", (cid,))
            self.assertEqual(cur.fetchone()[0], 0, f"Expected cascade delete in {table}")


if __name__ == "__main__":
    unittest.main()
