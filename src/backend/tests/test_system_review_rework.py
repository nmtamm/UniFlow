"""Automated System Tests: Review & Rework Management (end-to-end API + SQL Server triggers)."""

import json
import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database.database_connection import get_db_connection
from app.routers.task_router import router as task_router
from app.utils.auth_token import create_access_token


def _make_client() -> TestClient:
    app = FastAPI()
    app.include_router(task_router, prefix="/api")
    return TestClient(app, raise_server_exceptions=False)


class ReviewAndReworkSystemTests(unittest.TestCase):
    """End-to-end tests for task acceptance, manager review, rework blocking, and auto-done cascade."""

    def setUp(self):
        self.conn = get_db_connection()
        if self.conn is None:
            self.skipTest("SQL Server connection unavailable")
        self.conn.autocommit = False
        self.client = _make_client()
        self.suffix = uuid4().hex[:8]
        cur = self.conn.cursor()

        # Create isolated Manager and Member users
        self.user_ids = []
        for role_label in ("mgr", "mem"):
            cur.execute(
                "INSERT INTO [User] ([user_name], [password], [fullname]) "
                "OUTPUT INSERTED.[id] VALUES (?, ?, ?)",
                (f"__sys_rr_{role_label}_{self.suffix}", "HashedPass123!", f"RR {role_label}"),
            )
            self.user_ids.append(int(cur.fetchone()[0]))
        self.mgr_id, self.mem_id = self.user_ids

        # Create isolated project and memberships (role 1=Manager, 2=Member)
        cur.execute(
            "SET NOCOUNT ON; DECLARE @ids TABLE ([id] INT); "
            "INSERT INTO [Project] ([name], [server_id], [platform]) "
            "OUTPUT INSERTED.[id] INTO @ids VALUES (?, ?, ?); "
            "SELECT [id] FROM @ids;",
            (f"__sys_rr_proj_{self.suffix}", f"srv_rr_{self.suffix}", "Discord"),
        )
        self.project_id = int(cur.fetchone()[0])

        cur.execute(
            "INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id]) "
            "VALUES (?, ?, ?, 1), (?, ?, ?, 2)",
            (
                self.project_id,
                self.mgr_id,
                f"disc_rr_mgr_{self.suffix}",
                self.project_id,
                self.mem_id,
                f"disc_rr_mem_{self.suffix}",
            ),
        )
        self.conn.commit()

        self.mgr_headers = {"Authorization": f"Bearer {create_access_token(self.mgr_id)}"}
        self.mem_headers = {"Authorization": f"Bearer {create_access_token(self.mem_id)}"}
        self.due_iso = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()

    def tearDown(self):
        if getattr(self, "conn", None) is not None:
            try:
                cur = self.conn.cursor()
                cur.execute(
                    "DELETE FROM [Notification_User] WHERE [notification_id] IN "
                    "(SELECT [id] FROM [Notification] WHERE [task_id] IN "
                    "(SELECT [id] FROM [Task] WHERE [project_id] = ?))",
                    (self.project_id,),
                )
                cur.execute(
                    "DELETE FROM [Notification] WHERE [task_id] IN "
                    "(SELECT [id] FROM [Task] WHERE [project_id] = ?)",
                    (self.project_id,),
                )
                # Break parent_task_id self-FK before deleting tasks
                cur.execute(
                    "UPDATE [Task] SET [parent_task_id] = NULL WHERE [project_id] = ?",
                    (self.project_id,),
                )
                cur.execute("DELETE FROM [Task] WHERE [project_id] = ?", (self.project_id,))
                cur.execute(
                    "DELETE FROM [Project_Member] WHERE [project_id] = ?",
                    (self.project_id,),
                )
                cur.execute("DELETE FROM [Project] WHERE [id] = ?", (self.project_id,))
                cur.execute(
                    "DELETE FROM [User] WHERE [id] IN (?, ?)",
                    (self.mgr_id, self.mem_id),
                )
                self.conn.commit()
            finally:
                self.conn.close()

    def _create_task(self, *, title: str, actor_id: int, is_rework: bool = False, parent_task_id=None):
        payload = {
            "title": title,
            "description": f"Details for {title}",
            "due_date": self.due_iso,
            "user_id": self.mem_id,
            "personal": False,
            "is_rework": is_rework,
            "parent_task_id": parent_task_id,
        }
        res = self.client.post(
            f"/api/{actor_id}/projects/{self.project_id}/tasks",
            data={"task": json.dumps(payload)},
            headers=self.mgr_headers if actor_id == self.mgr_id else self.mem_headers,
        )
        return res

    def test_e2e_official_task_review_approval_persists_review_and_completion_time(self):
        # 1. Manager assigns official task -> starts in pending-accept
        create_res = self._create_task(title="Implement Auth", actor_id=self.mgr_id)
        self.assertEqual(create_res.status_code, 200, create_res.text)
        task = create_res.json()
        task_id = task["id"]
        self.assertEqual(task["status"], "pending-accept")

        # 2. Member accepts task -> to-do
        acc_res = self.client.post(
            f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{task_id}/accept",
            headers=self.mem_headers,
        )
        self.assertEqual(acc_res.status_code, 200)
        self.assertEqual(acc_res.json()["status"], "to-do")

        # 3. Member progresses: to-do -> on-going -> in-review
        for exp, nxt in (("to-do", "on-going"), ("on-going", "in-review")):
            step = self.client.patch(
                f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{task_id}/status",
                json={"expected_status": exp, "status": nxt},
                headers=self.mem_headers,
            )
            self.assertEqual(step.status_code, 200)
            self.assertEqual(step.json()["status"], nxt)

        # 4. Manager approves in-review -> done with review note
        approve_res = self.client.patch(
            f"/api/{self.mgr_id}/projects/{self.project_id}/tasks/{task_id}/status",
            json={
                "expected_status": "in-review",
                "status": "done",
                "review": "  Clean implementation and passing tests.  ",
            },
            headers=self.mgr_headers,
        )
        self.assertEqual(approve_res.status_code, 200, approve_res.text)
        self.assertEqual(approve_res.json()["status"], "done")
        self.assertEqual(
            approve_res.json()["review"], "Clean implementation and passing tests."
        )

        # 5. Verify SQL Server persistence (status, review, complete_time) and GET detail
        cur = self.conn.cursor()
        cur.execute(
            "SELECT [status], [review], [complete_time] FROM [Task] WHERE [id] = ?",
            (task_id,),
        )
        row = cur.fetchone()
        self.assertEqual(row[0], "done")
        self.assertEqual(row[1], "Clean implementation and passing tests.")
        self.assertIsNotNone(row[2])

        detail_res = self.client.get(
            f"/api/{self.mgr_id}/projects/{self.project_id}/tasks/{task_id}",
            headers=self.mgr_headers,
        )
        self.assertEqual(detail_res.status_code, 200)
        self.assertEqual(
            detail_res.json()["review"], "Clean implementation and passing tests."
        )

    def test_e2e_rework_blocks_parent_completion_and_auto_cascades_parent_to_done(self):
        # 1. Create parent task and move it to in-review
        parent_res = self._create_task(title="Parent Feature", actor_id=self.mgr_id)
        self.assertEqual(parent_res.status_code, 200)
        parent_id = parent_res.json()["id"]

        self.assertEqual(
            self.client.post(
                f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{parent_id}/accept",
                headers=self.mem_headers,
            ).status_code,
            200,
        )
        for exp, nxt in (("to-do", "on-going"), ("on-going", "in-review")):
            self.assertEqual(
                self.client.patch(
                    f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{parent_id}/status",
                    json={"expected_status": exp, "status": nxt},
                    headers=self.mem_headers,
                ).status_code,
                200,
            )

        # 2. Manager creates child rework task (starts directly in to-do)
        rework_res = self._create_task(
            title="Fix Edge Case",
            actor_id=self.mgr_id,
            is_rework=True,
            parent_task_id=parent_id,
        )
        self.assertEqual(rework_res.status_code, 200, rework_res.text)
        rework = rework_res.json()
        rework_id = rework["id"]
        self.assertEqual(rework["status"], "to-do")
        self.assertEqual(rework["parent_task_id"], parent_id)

        # 3. Parent CANNOT be manually marked done while child rework is still open
        blocked = self.client.patch(
            f"/api/{self.mgr_id}/projects/{self.project_id}/tasks/{parent_id}/status",
            json={"expected_status": "in-review", "status": "done", "review": "Premature"},
            headers=self.mgr_headers,
        )
        self.assertNotEqual(blocked.status_code, 200)
        cur = self.conn.cursor()
        cur.execute("SELECT [status] FROM [Task] WHERE [id] = ?", (parent_id,))
        self.assertNotEqual(cur.fetchone()[0], "done")

        # 4. Member completes rework task: to-do -> on-going -> in-review
        for exp, nxt in (("to-do", "on-going"), ("on-going", "in-review")):
            step = self.client.patch(
                f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{rework_id}/status",
                json={"expected_status": exp, "status": nxt},
                headers=self.mem_headers,
            )
            self.assertEqual(step.status_code, 200)

        # 5. Manager approves rework task -> done; SQL trigger cascades parent to done!
        done_rework = self.client.patch(
            f"/api/{self.mgr_id}/projects/{self.project_id}/tasks/{rework_id}/status",
            json={"expected_status": "in-review", "status": "done", "review": "Rework verified."},
            headers=self.mgr_headers,
        )
        self.assertEqual(done_rework.status_code, 200, done_rework.text)

        cur.execute(
            "SELECT [id], [status] FROM [Task] WHERE [id] IN (?, ?)",
            (parent_id, rework_id),
        )
        statuses = {int(r[0]): r[1] for r in cur.fetchall()}
        self.assertEqual(statuses[rework_id], "done")
        self.assertEqual(
            statuses[parent_id],
            "done",
            "Expected trg_Task_ChainCascadeDone to auto-complete parent task when rework finishes",
        )

    def test_e2e_member_cannot_approve_project_task_and_error_status_is_403(self):
        create_res = self._create_task(title="RBAC Check Task", actor_id=self.mgr_id)
        task_id = create_res.json()["id"]
        self.client.post(
            f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{task_id}/accept",
            headers=self.mem_headers,
        )
        for exp, nxt in (("to-do", "on-going"), ("on-going", "in-review")):
            self.client.patch(
                f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{task_id}/status",
                json={"expected_status": exp, "status": nxt},
                headers=self.mem_headers,
            )

        res = self.client.patch(
            f"/api/{self.mem_id}/projects/{self.project_id}/tasks/{task_id}/status",
            json={"expected_status": "in-review", "status": "done", "review": "Self approve"},
            headers=self.mem_headers,
        )
        # Task must remain in-review in DB
        cur = self.conn.cursor()
        cur.execute("SELECT [status] FROM [Task] WHERE [id] = ?", (task_id,))
        self.assertEqual(cur.fetchone()[0], "in-review")
        # Expected 403 Forbidden (flags defect if router turns TaskError into 500)
        self.assertEqual(res.status_code, 403)


if __name__ == "__main__":
    unittest.main()
