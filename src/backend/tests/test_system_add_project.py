"""Automated System Tests: Add Project (end-to-end HTTP API + real local SQL Server)."""

import unittest
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database.database_connection import get_db_connection
from app.routers.project_router import router as project_router


def _make_client() -> TestClient:
    app = FastAPI()
    app.include_router(project_router, prefix="/api")
    return TestClient(app, raise_server_exceptions=False)


class AddProjectSystemTests(unittest.TestCase):
    """End-to-end system tests for Discord/Telegram project onboarding against UniFlowDB."""

    def setUp(self):
        self.conn = get_db_connection()
        if self.conn is None:
            self.skipTest("SQL Server connection unavailable")
        self.conn.autocommit = False
        self.client = _make_client()
        self.suffix = uuid4().hex[:8]
        self.created_user_ids: list[int] = []
        self.created_server_ids: list[str] = []
        self.created_tg_chat_ids: list[int] = []

        cur = self.conn.cursor()
        for label in ("mgr", "mem"):
            username = f"__sys_ap_{label}_{self.suffix}"
            cur.execute(
                "INSERT INTO [User] ([user_name], [password], [fullname]) "
                "OUTPUT INSERTED.[id] VALUES (?, ?, ?)",
                (username, "HashedPass123!", f"SysTest {label.upper()}"),
            )
            self.created_user_ids.append(int(cur.fetchone()[0]))
        self.mgr_id, self.mem_id = self.created_user_ids
        self.mgr_username = f"__sys_ap_mgr_{self.suffix}"
        self.mem_username = f"__sys_ap_mem_{self.suffix}"
        self.conn.commit()

    def tearDown(self):
        if getattr(self, "conn", None) is not None:
            try:
                cur = self.conn.cursor()
                if self.created_server_ids:
                    placeholders = ", ".join("?" for _ in self.created_server_ids)
                    cur.execute(
                        f"SELECT [id] FROM [Project] WHERE [server_id] IN ({placeholders})",
                        self.created_server_ids,
                    )
                    project_ids = [int(r[0]) for r in cur.fetchall()]
                    if project_ids:
                        p_ph = ", ".join("?" for _ in project_ids)
                        cur.execute(
                            f"DELETE FROM [Project_Member] WHERE [project_id] IN ({p_ph})",
                            project_ids,
                        )
                        cur.execute(
                            f"DELETE FROM [Project] WHERE [id] IN ({p_ph})",
                            project_ids,
                        )
                    cur.execute(
                        f"DELETE FROM [Temp_Discord_Server] WHERE [server_id] IN ({placeholders})",
                        self.created_server_ids,
                    )
                if self.created_tg_chat_ids:
                    tg_ph = ", ".join("?" for _ in self.created_tg_chat_ids)
                    cur.execute(
                        f"DELETE FROM [Temp_Telegram_Group] WHERE [chat_id] IN ({tg_ph})",
                        self.created_tg_chat_ids,
                    )
                if self.created_user_ids:
                    u_ph = ", ".join("?" for _ in self.created_user_ids)
                    cur.execute(
                        f"DELETE FROM [Temp_Discord_Server] WHERE [user_id] IN ({u_ph})",
                        self.created_user_ids,
                    )
                    cur.execute(
                        f"DELETE FROM [User] WHERE [id] IN ({u_ph})",
                        self.created_user_ids,
                    )
                self.conn.commit()
            finally:
                self.conn.close()

    def test_e2e_add_discord_project_persists_members_and_cleans_temp_servers(self):
        server_id = f"disc_srv_{self.suffix}"
        self.created_server_ids.append(server_id)
        project_name = f"SysDiscord_{self.suffix}"

        # Seed temporary Discord server record as produced by OAuth callback
        cur = self.conn.cursor()
        cur.execute(
            "INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name]) "
            "VALUES (?, ?, ?)",
            (self.mgr_id, server_id, project_name),
        )
        self.conn.commit()

        # 1. Verify existence check is False prior to creation
        pre_check = self.client.get(
            f"/api/{self.mgr_id}/projects/check-existence",
            params={"server_id": server_id},
        )
        self.assertEqual(pre_check.status_code, 200)
        self.assertEqual(pre_check.json(), {"exists": False})

        # 2. Verify roles endpoint returns Manager (1) and Member (2)
        roles_res = self.client.get("/api/roles")
        self.assertEqual(roles_res.status_code, 200)
        role_names = {r["name"] for r in roles_res.json()["roles"]}
        self.assertTrue({"Manager", "Member"}.issubset(role_names))

        # 3. Create project via HTTP POST
        create_res = self.client.post(
            f"/api/{self.mgr_id}/projects",
            params={"name": project_name, "server_id": server_id, "platform": "discord"},
            json={
                "members": [
                    {
                        "user_name": self.mgr_username,
                        "messaging_account_id": f"disc_acc_mgr_{self.suffix}",
                        "role": 1,
                    },
                    {
                        "user_name": self.mem_username,
                        "messaging_account_id": f"disc_acc_mem_{self.suffix}",
                        "role": 2,
                    },
                ]
            },
        )
        self.assertEqual(create_res.status_code, 200)
        self.assertTrue(create_res.json()["success"])

        # 4. Verify existence check is now True
        post_check = self.client.get(
            f"/api/{self.mgr_id}/projects/check-existence",
            params={"server_id": server_id},
        )
        self.assertEqual(post_check.status_code, 200)
        self.assertEqual(post_check.json(), {"exists": True})

        # 5. Verify SQL persistence & cleanup of Temp_Discord_Server
        cur.execute(
            "SELECT [id], [name], [platform] FROM [Project] WHERE [server_id] = ?",
            (server_id,),
        )
        proj_row = cur.fetchone()
        self.assertIsNotNone(proj_row)
        project_id = int(proj_row[0])
        self.assertEqual(proj_row[1], project_name)
        self.assertEqual(proj_row[2], "Discord")

        cur.execute(
            "SELECT COUNT(*) FROM [Temp_Discord_Server] WHERE [user_id] = ?",
            (self.mgr_id,),
        )
        self.assertEqual(cur.fetchone()[0], 0)

        # 6. Verify subsequent read endpoints reflect the new project & roles
        role_res = self.client.get(f"/api/{self.mgr_id}/projects/{project_id}/role")
        self.assertEqual(role_res.status_code, 200)
        self.assertEqual(role_res.json(), "Manager")

        members_res = self.client.get(f"/api/{self.mgr_id}/projects/{project_id}/members")
        self.assertEqual(members_res.status_code, 200)
        returned_users = {m["username"]: m["role"] for m in members_res.json()}
        self.assertEqual(
            returned_users,
            {self.mgr_username: "Manager", self.mem_username: "Member"},
        )

    def test_e2e_add_telegram_project_and_migrate_supergroup_server_id(self):
        numeric_seed = int(self.suffix[:6], 16)
        old_chat_num = -(1001000000 + numeric_seed)
        new_chat_num = -(1009000000 + numeric_seed)
        old_chat_id = str(old_chat_num)
        new_chat_id = str(new_chat_num)
        self.created_server_ids.extend([old_chat_id, new_chat_id])
        self.created_tg_chat_ids.extend([old_chat_num, new_chat_num])
        project_name = f"SysTelegram_{self.suffix}"

        cur = self.conn.cursor()
        cur.execute(
            "INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role]) "
            "VALUES (?, ?, ?, ?, ?)",
            (old_chat_num, project_name, 100000 + numeric_seed, self.mgr_username, "creator"),
        )
        self.conn.commit()

        create_res = self.client.post(
            f"/api/{self.mgr_id}/projects",
            params={"name": project_name, "server_id": old_chat_id, "platform": "telegram"},
            json={
                "members": [
                    {
                        "user_name": self.mgr_username,
                        "messaging_account_id": f"tg_acc_{self.suffix}",
                        "role": 1,
                    }
                ]
            },
        )
        self.assertEqual(create_res.status_code, 200)

        # Temp_Telegram_Group cleaned up
        cur.execute(
            "SELECT COUNT(*) FROM [Temp_Telegram_Group] WHERE [chat_id] = ?",
            (old_chat_num,),
        )
        self.assertEqual(cur.fetchone()[0], 0)

        # Migrate server_id (group -> supergroup)
        mig_res = self.client.post(
            "/api/projects/update-server-id",
            json={"old_server_id": old_chat_id, "new_server_id": new_chat_id},
        )
        self.assertEqual(mig_res.status_code, 200)
        self.assertTrue(mig_res.json()["success"])

        cur.execute(
            "SELECT [platform] FROM [Project] WHERE [server_id] = ?",
            (new_chat_id,),
        )
        row = cur.fetchone()
        self.assertIsNotNone(row)
        self.assertEqual(row[0], "Telegram")

    def test_e2e_add_project_with_nonexistent_user_does_not_create_orphan_project(self):
        server_id = f"disc_bad_{self.suffix}"
        self.created_server_ids.append(server_id)

        res = self.client.post(
            f"/api/{self.mgr_id}/projects",
            params={"name": f"BadProj_{self.suffix}", "server_id": server_id, "platform": "Discord"},
            json={
                "members": [
                    {
                        "user_name": f"no_such_user_{self.suffix}",
                        "messaging_account_id": "acc-x",
                        "role": 1,
                    }
                ]
            },
        )
        # Verify no orphan project was written to SQL Server
        cur = self.conn.cursor()
        cur.execute("SELECT COUNT(*) FROM [Project] WHERE [server_id] = ?", (server_id,))
        self.assertEqual(cur.fetchone()[0], 0)
        # Expected client error 400 (note: flags defect if router leaks ProjectError as 500)
        self.assertEqual(res.status_code, 400)


if __name__ == "__main__":
    unittest.main()
