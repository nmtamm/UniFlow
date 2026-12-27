"""Automated Unit Tests: Add Project (isolated, mocked persistence/external services)."""

import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.project import ProjectError
from app.routers.project_router import router as project_router
from app.schemas.project import ProjectMember
from app.services.projects.service import ProjectService


def _make_client() -> TestClient:
    app = FastAPI()
    app.include_router(project_router, prefix="/api")
    return TestClient(app, raise_server_exceptions=False)


class AddProjectServiceUnitTests(unittest.IsolatedAsyncioTestCase):
    """Equivalence Partitioning, Error Handling & Platform Cleanup for ProjectService.add_project."""

    def _build_service(self):
        backend = MagicMock()
        service = ProjectService(backend=backend)
        service.database_services = MagicMock()
        return service, backend

    async def test_add_discord_project_normalizes_platform_and_cleans_temp_servers(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.side_effect = [
            (10, "mgr_user"),
            (11, "mem_user"),
        ]
        backend.add_project.return_value = 42
        backend.add_project_member.side_effect = [True, True]
        backend.get_manager_id.return_value = 10
        service.database_services.messaging.delete_temp_discord_servers.return_value = True

        members = [
            ProjectMember(user_name="mgr_user", messaging_account_id="disc-10", role=1),
            ProjectMember(user_name="mem_user", messaging_account_id="disc-11", role=2),
        ]

        await service.add_project("Alpha", "srv-discord-1", "dIsCoRd", members)

        backend.add_project.assert_called_once_with("Alpha", "srv-discord-1", "Discord")
        self.assertEqual(backend.add_project_member.call_count, 2)
        backend.add_project_member.assert_any_call(42, 10, "disc-10", 1)
        backend.add_project_member.assert_any_call(42, 11, "disc-11", 2)
        backend.get_manager_id.assert_called_once_with(10, 42)
        service.database_services.messaging.delete_temp_discord_servers.assert_called_once_with(10)
        service.database_services.messaging.delete_temp_telegram_groups.assert_not_called()

    async def test_add_telegram_project_normalizes_platform_and_cleans_temp_groups(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.return_value = (20, "tg_mgr")
        backend.add_project.return_value = 77
        backend.add_project_member.return_value = True
        service.database_services.messaging.delete_temp_telegram_groups.return_value = True

        members = [
            ProjectMember(user_name="tg_mgr", messaging_account_id="tg-20", role=1),
        ]

        await service.add_project("Beta", "-100999", "TELEGRAM", members)

        backend.add_project.assert_called_once_with("Beta", "-100999", "Telegram")
        backend.add_project_member.assert_called_once_with(77, 20, "tg-20", 1)
        service.database_services.messaging.delete_temp_telegram_groups.assert_called_once_with("-100999")
        service.database_services.messaging.delete_temp_discord_servers.assert_not_called()

    async def test_add_project_rejects_invalid_platforms(self):
        for bad_platform in ("slack", "teams", "", "whatsapp"):
            with self.subTest(platform=bad_platform):
                service, backend = self._build_service()
                with self.assertRaises(ProjectError) as ctx:
                    await service.add_project(
                        "Invalid",
                        "srv-1",
                        bad_platform,
                        [ProjectMember(user_name="u1", messaging_account_id="m1", role=1)],
                    )
                self.assertEqual(ctx.exception.status_code, 400)
                backend.add_project.assert_not_called()

    async def test_add_project_rejects_nonexistent_username(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.side_effect = [
            (10, "valid_user"),
            None,
        ]
        members = [
            ProjectMember(user_name="valid_user", messaging_account_id="acc-1", role=1),
            ProjectMember(user_name="ghost_user", messaging_account_id="acc-2", role=2),
        ]

        with self.assertRaises(ProjectError) as ctx:
            await service.add_project("Gamma", "srv-2", "Discord", members)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("ghost_user", ctx.exception.detail)
        backend.add_project.assert_not_called()

    async def test_add_project_raises_500_when_project_insert_fails(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.return_value = (10, "mgr")
        backend.add_project.return_value = None

        with self.assertRaises(ProjectError) as ctx:
            await service.add_project(
                "Delta",
                "srv-dup",
                "Discord",
                [ProjectMember(user_name="mgr", messaging_account_id="acc-1", role=1)],
            )

        self.assertEqual(ctx.exception.status_code, 500)
        backend.add_project_member.assert_not_called()

    async def test_add_project_raises_400_when_member_insert_fails(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.return_value = (10, "mgr")
        backend.add_project.return_value = 99
        backend.add_project_member.return_value = False

        with self.assertRaises(ProjectError) as ctx:
            await service.add_project(
                "Epsilon",
                "srv-3",
                "Discord",
                [ProjectMember(user_name="mgr", messaging_account_id="acc-1", role=1)],
            )

        self.assertEqual(ctx.exception.status_code, 400)
        service.database_services.messaging.delete_temp_discord_servers.assert_not_called()

    async def test_add_project_raises_500_when_discord_temp_cleanup_fails(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.return_value = (10, "mgr")
        backend.add_project.return_value = 99
        backend.add_project_member.return_value = True
        backend.get_manager_id.return_value = 10
        service.database_services.messaging.delete_temp_discord_servers.return_value = False

        with self.assertRaises(ProjectError) as ctx:
            await service.add_project(
                "Zeta",
                "srv-4",
                "Discord",
                [ProjectMember(user_name="mgr", messaging_account_id="acc-1", role=1)],
            )

        self.assertEqual(ctx.exception.status_code, 500)

    async def test_add_project_raises_500_when_telegram_temp_cleanup_fails(self):
        service, backend = self._build_service()
        service.database_services.auth.get_user_by_username.return_value = (10, "mgr")
        backend.add_project.return_value = 100
        backend.add_project_member.return_value = True
        service.database_services.messaging.delete_temp_telegram_groups.return_value = False

        with self.assertRaises(ProjectError) as ctx:
            await service.add_project(
                "Eta",
                "-100123",
                "Telegram",
                [ProjectMember(user_name="mgr", messaging_account_id="acc-1", role=1)],
            )

        self.assertEqual(ctx.exception.status_code, 500)

    async def test_check_project_existence_returns_boolean(self):
        service, backend = self._build_service()
        backend.get_project_id.return_value = 5
        self.assertTrue(await service.check_project_existence("srv-exists"))

        backend.get_project_id.return_value = None
        self.assertFalse(await service.check_project_existence("srv-missing"))


class AddProjectRouterUnitTests(unittest.TestCase):
    """Router contract & schema validation tests for Add Project endpoints."""

    def setUp(self):
        self.client = _make_client()

    def test_add_project_router_success(self):
        with patch.object(ProjectService, "add_project", new=AsyncMock(return_value=None)) as mock_add:
            res = self.client.post(
                "/api/1/projects",
                params={"name": "UniFlow", "server_id": "srv-123", "platform": "Discord"},
                json={
                    "members": [
                        {"user_name": "mgr", "messaging_account_id": "disc-1", "role": 1}
                    ]
                },
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            res.json(),
            {"success": True, "message": "Project 'UniFlow' added successfully."},
        )
        mock_add.assert_awaited_once()

    def test_add_project_router_rejects_missing_member_fields_with_422(self):
        res = self.client.post(
            "/api/1/projects",
            params={"name": "UniFlow", "server_id": "srv-123", "platform": "Discord"},
            json={"members": [{"user_name": "mgr"}]},
        )
        self.assertEqual(res.status_code, 422)

    def test_check_project_existence_router(self):
        with patch.object(
            ProjectService, "check_project_existence", new=AsyncMock(return_value=True)
        ):
            res = self.client.get(
                "/api/1/projects/check-existence",
                params={"server_id": "srv-123"},
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"exists": True})

    def test_get_roles_router(self):
        roles = [{"id": 1, "name": "Manager"}, {"id": 2, "name": "Member"}]
        with patch.object(ProjectService, "get_roles", new=AsyncMock(return_value=roles)):
            res = self.client.get("/api/roles")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"roles": roles})

    def test_update_server_id_router(self):
        with patch.object(ProjectService, "update_server_id", new=AsyncMock(return_value=None)) as mock_upd:
            res = self.client.post(
                "/api/projects/update-server-id",
                json={"old_server_id": "-1001", "new_server_id": "-1002"},
            )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["success"])
        mock_upd.assert_awaited_once_with("-1001", "-1002")

    def test_remaining_project_router_endpoints_and_error_paths(self):
        from fastapi import HTTPException
        from starlette.responses import JSONResponse
        from app.error.project import ProjectSettingsError
        from app.routers.project_router import execute_project_settings

        self.assertEqual(execute_project_settings(lambda: {"ok": True}), {"ok": True})
        err_resp = execute_project_settings(
            lambda: (_ for _ in ()).throw(ProjectSettingsError(409, "conflict", code="C"))
        )
        self.assertEqual(err_resp.status_code, 409)
        err_500 = execute_project_settings(
            lambda: (_ for _ in ()).throw(RuntimeError("boom"))
        )
        self.assertEqual(err_500.status_code, 500)

        with patch.object(ProjectService, "get_projects", new=AsyncMock(return_value=[{"id": 1}])):
            self.assertEqual(self.client.get("/api/1/projects").status_code, 200)
        with patch.object(ProjectService, "get_projects", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(self.client.get("/api/1/projects").status_code, 500)

        with patch.object(ProjectService, "get_role", new=AsyncMock(return_value="Manager")):
            self.assertEqual(self.client.get("/api/1/projects/2/role").json(), "Manager")
        with patch.object(ProjectService, "get_role", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(self.client.get("/api/1/projects/2/role").status_code, 500)

        with patch.object(ProjectService, "get_project_member_ids", new=AsyncMock(return_value=[1, 2])):
            self.assertEqual(self.client.get("/api/1/projects/2/member-ids").json(), [1, 2])
        with patch.object(ProjectService, "get_project_member_ids", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(self.client.get("/api/1/projects/2/member-ids").status_code, 500)

        with patch.object(ProjectService, "get_project_members", new=AsyncMock(return_value=[{"user_id": 1}])):
            self.assertEqual(self.client.get("/api/1/projects/2/members").json(), [{"user_id": 1}])
        with patch.object(ProjectService, "get_project_members", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(self.client.get("/api/1/projects/2/members").status_code, 500)

        with patch.object(ProjectService, "check_project_existence", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(
                self.client.get("/api/1/projects/check-existence", params={"server_id": "s"}).status_code,
                500,
            )

        with patch.object(ProjectService, "update_server_id", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(
                self.client.post("/api/projects/update-server-id", json={"old_server_id": "a", "new_server_id": "b"}).status_code,
                500,
            )

        with patch.object(ProjectService, "get_roles", new=AsyncMock(side_effect=RuntimeError("db"))):
            self.assertEqual(self.client.get("/api/roles").status_code, 500)

        with patch.object(
            ProjectService, "get_settings", new=AsyncMock(return_value=JSONResponse(status_code=403, content={"detail": "no"}))
        ):
            self.assertEqual(self.client.get("/api/1/projects/2/platform-members").status_code, 403)

        with patch.object(
            ProjectService, "get_settings", new=AsyncMock(return_value={"platform": "Slack", "server_id": "s"})
        ):
            self.assertEqual(self.client.get("/api/1/projects/2/platform-members").status_code, 400)

        with patch.object(
            ProjectService, "get_settings", new=AsyncMock(return_value={"platform": "Discord", "server_id": "s"})
        ), patch(
            "app.routers.project_router.MessagingService"
        ) as msg_cls:
            msg_cls.return_value.get_members = AsyncMock(side_effect=HTTPException(status_code=502, detail="bad gw"))
            self.assertEqual(self.client.get("/api/1/projects/2/platform-members").status_code, 502)
            msg_cls.return_value.get_members = AsyncMock(side_effect=RuntimeError("crash"))
            self.assertEqual(self.client.get("/api/1/projects/2/platform-members").status_code, 500)


class ProjectServiceAdditionalUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_service_delegates_and_llm_call_enabled(self):
        from datetime import datetime, timedelta, timezone
        from app.schemas.project import AutoServiceStatus, Project

        backend = MagicMock()
        svc = ProjectService(backend=backend)

        backend.get_roles.return_value = [{"id": 1, "name": "Manager"}]
        self.assertEqual(await svc.get_roles(), [{"id": 1, "name": "Manager"}])

        backend.get_project_id.return_value = 5
        self.assertEqual(await svc.get_project_id("srv"), 5)
        self.assertTrue(await svc.check_project_existence("srv"))
        backend.get_project_id.return_value = None
        self.assertFalse(await svc.check_project_existence("srv"))

        backend.get_projects.return_value = [{"id": 5}]
        self.assertEqual(await svc.get_projects(1), [{"id": 5}])

        backend.get_role.return_value = "Manager"
        self.assertEqual(await svc.get_role(1, 5), "Manager")
        await svc.require_manager(1, 5)

        backend.get_role.return_value = "Member"
        with self.assertRaises(ProjectError) as ctx_role:
            await svc.require_manager(1, 5)
        self.assertEqual(ctx_role.exception.status_code, 403)

        backend.get_project_members.return_value = [{"user_id": 1}, {"user_id": 2}]
        self.assertEqual(len(await svc.get_project_members(5)), 2)
        self.assertEqual(await svc.get_project_member_ids(5), [1, 2])

        backend.get_manager_id.return_value = 1
        self.assertEqual(await svc.get_manager_id(2, 5), 1)

        proj = Project(
            id=5, name="P", server_id="s", platform="Discord",
            llm_cooldown_minutes=30,
        )
        backend.get_project.return_value = proj
        self.assertEqual(await svc.get_project(5), proj)
        self.assertTrue(await svc.llm_call_enabled(5))

        proj_proc = Project(
            id=5, name="P", server_id="s", platform="Discord",
            extraction_status=AutoServiceStatus.PROCESSING,
        )
        backend.get_project.return_value = proj_proc
        self.assertFalse(await svc.llm_call_enabled(5))

        recent = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        proj_cool = Project(
            id=5, name="P", server_id="s", platform="Discord",
            llm_cooldown_minutes=30, latest_extraction_time=recent,
        )
        backend.get_project.return_value = proj_cool
        self.assertFalse(await svc.llm_call_enabled(5))

        backend.get_project.return_value = None
        with self.assertRaises(ProjectError) as ctx_404:
            await svc.llm_call_enabled(5)
        self.assertEqual(ctx_404.exception.status_code, 404)

        await svc.update_latest_reminder_time("s")
        await svc.update_project_summarization_status(5, AutoServiceStatus.IDLE)
        await svc.update_project_extraction_status(5, AutoServiceStatus.COMPLETED)
        await svc.update_private_channel_id(5, 1, "ch-1")
        await svc.get_private_channels_ids(5)
        await svc.get_settings(5, 1)
        await svc.update_settings(5, 1, {"name": "New"})
        await svc.add_managed_project_member(5, 1, "u", "m")
        await svc.add_managed_project_members(5, 1, [])
        await svc.remove_managed_project_member(5, 1, 2)
        await svc.delete_managed_project(5, 1)
        await svc.update_server_id("old", "new")
        await svc.get_all_projects()


class ProjectRepositoryUnitTests(unittest.TestCase):
    def _make_repo(self):
        conn = MagicMock()
        cursor = conn.cursor.return_value
        conn.cursor.return_value = cursor
        conn.__enter__ = MagicMock(return_value=conn)
        conn.__exit__ = MagicMock(return_value=False)
        cursor.__enter__ = MagicMock(return_value=cursor)
        cursor.__exit__ = MagicMock(return_value=False)
        from app.services.projects.repository import ProjectRepository
        return ProjectRepository(connection_factory=lambda: conn), conn, cursor

    def test_project_repository_crud_and_queries(self):
        from app.schemas.project import AutoServiceStatus

        repo, conn, cursor = self._make_repo()

        cursor.rowcount = 1
        self.assertTrue(repo.add_project_member(1, 2, "m-2", 2))
        cursor.execute.side_effect = RuntimeError("db err")
        self.assertFalse(repo.add_project_member(1, 2, "m-2", 2))
        cursor.execute.side_effect = None

        cursor.rowcount = 1
        cursor.fetchone.return_value = (10,)
        self.assertEqual(repo.add_project("Alpha", "srv-1", "Discord"), 10)
        cursor.rowcount = 0
        self.assertIsNone(repo.add_project("Alpha", "srv-1", "Discord"))
        cursor.rowcount = 1
        cursor.fetchone.return_value = None
        self.assertIsNone(repo.add_project("Alpha", "srv-1", "Discord"))
        cursor.execute.side_effect = RuntimeError("err")
        self.assertIsNone(repo.add_project("Alpha", "srv-1", "Discord"))
        cursor.execute.side_effect = None

        cursor.fetchall.return_value = [(1, "Manager"), (2, "Member")]
        self.assertEqual(len(repo.get_roles()), 2)

        cursor.fetchone.return_value = (10,)
        self.assertEqual(repo.get_project_id("srv-1"), 10)
        cursor.fetchone.return_value = None
        self.assertIsNone(repo.get_project_id("srv-1"))

        cursor.fetchall.return_value = [(2, "alice", "Alice", "m-2", "pc-2", "Manager")]
        members = repo.get_project_members(10)
        self.assertEqual(members[0]["username"], "alice")
        self.assertEqual(repo.get_private_channel_ids(10), ["pc-2"])

        cursor.fetchall.return_value = [(10, "Alpha", "Discord")]
        projects = repo.get_projects(2)
        self.assertEqual(len(projects), 1)

        cursor.fetchone.return_value = ("Manager",)
        self.assertEqual(repo.get_role(2, 10), "Manager")
        cursor.fetchone.return_value = None
        self.assertIsNone(repo.get_role(2, 10))

        # get_managed_projects
        cursor.fetchall.return_value = [(10, "Alpha", "Discord")]
        cursor.fetchone.return_value = ("Manager",)
        self.assertEqual(len(repo.get_managed_projects(2)), 1)

        cursor.fetchone.return_value = (2,)
        self.assertEqual(repo.get_manager_id(2, 10), 2)
        cursor.fetchone.return_value = None
        self.assertIsNone(repo.get_manager_id(2, 10))

        repo.update_latest_extraction_time("srv-1")
        repo.update_latest_summarization_time("srv-1")
        repo.update_latest_reminder_time("srv-1")

        cursor.fetchall.return_value = [(10,), (11,)]
        self.assertEqual(repo.get_unread_project_ids(2), [10, 11])
        repo.mark_project_reminders_read(2, 10)

        cursor.fetchall.return_value = [
            (10, "Alpha", "srv-1", "Discord", None, None, 60, 30, 30, None, 1440, "idle", "completed", False, True, 200)
        ]
        all_projs = repo.get_all_projects()
        self.assertEqual(len(all_projs), 1)
        self.assertEqual(repo.get_project(10).id, 10)
        self.assertIsNone(repo.get_project(999))

        repo.update_project_summarization_status(10, AutoServiceStatus.COMPLETED)
        repo.update_project_extraction_status(10, AutoServiceStatus.FAILED)
        repo.update_private_channel_id(2, 10, "pc-9")
        repo.update_server_id("srv-1", "srv-2")

        # Exception paths for status/update helpers
        cursor.execute.side_effect = RuntimeError("db fail")
        repo.get_roles()
        repo.get_project_id("srv-1")
        repo.get_project_members(10)
        repo.get_role(2, 10)
        repo.get_manager_id(2, 10)
        repo.update_latest_extraction_time("srv-1")
        repo.update_latest_summarization_time("srv-1")
        repo.update_latest_reminder_time("srv-1")
        repo.get_unread_project_ids(2)
        repo.mark_project_reminders_read(2, 10)
        repo.get_all_projects()
        repo.update_project_summarization_status(10, AutoServiceStatus.IDLE)
        repo.update_project_extraction_status(10, AutoServiceStatus.IDLE)
        repo.update_private_channel_id(2, 10, "pc-9")
        repo.update_server_id("srv-1", "srv-2")
        with self.assertRaises(RuntimeError):
            repo.get_projects(2)

    def test_project_repository_settings_and_record_helpers(self):
        from app.services.projects.repository import ProjectRepository, ProjectSettingsError

        unavailable = ProjectRepository(connection_factory=lambda: None)
        with self.assertRaises(ProjectSettingsError) as ctx_unavail:
            with unavailable.settings_connection():
                pass
        self.assertEqual(ctx_unavail.exception.status_code, 503)

        repo, conn, cursor = self._make_repo()

        # update_project_record & update_project_member_record validation
        with self.assertRaises(ValueError):
            repo.update_project_record(cursor, {"bad_col": 1}, project_id=1)
        self.assertFalse(repo.update_project_record(cursor, {}, project_id=1))
        with self.assertRaises(ValueError):
            repo.update_project_record(cursor, {"name": "X"})
        with self.assertRaises(ValueError):
            repo.update_project_record(cursor, {"name": "X"}, project_id=1, server_id="s")

        with self.assertRaises(ValueError):
            repo.update_project_member_record(cursor, {"bad_col": 1}, user_id=1, project_id=1)
        self.assertFalse(repo.update_project_member_record(cursor, {}, user_id=1, project_id=1))
        with self.assertRaises(ValueError):
            repo.update_project_member_record(cursor, {"is_read_remind": 1})

        # _read_project_settings & get_settings
        cursor.fetchone.side_effect = [
            (1, "Manager"),  # _require_project_manager
            (1, "Alpha", "srv-1", "Discord", False, 30, False, 60, 200, 30, 1440, 2),
        ]
        settings = repo.get_settings(1, 5)
        self.assertEqual(settings["name"], "Alpha")
        self.assertEqual(settings["member_count"], 2)
        self.assertEqual(settings["server_id"], "srv-1")
        self.assertEqual(settings["platform"], "Discord")

        # _require_project_manager 404 & 403
        cursor.fetchone.side_effect = [None]
        with self.assertRaises(ProjectSettingsError) as ctx_404:
            repo._require_project_manager(cursor, 1, 5)
        self.assertEqual(ctx_404.exception.status_code, 404)

        cursor.fetchone.side_effect = [(1, "Member")]
        with self.assertRaises(ProjectSettingsError) as ctx_403:
            repo._require_project_manager(cursor, 1, 5)
        self.assertEqual(ctx_403.exception.status_code, 403)

        # lock_ai_policy & reset_ai_policy
        cursor.fetchone.side_effect = [
            (True, 2),
            (1, "Alpha", "srv-1", "Discord", False, 30, False, 60, 200, 30, 1440, 2),
        ]
        self.assertEqual(repo.lock_ai_policy(cursor, 1), (True, 2))
        repo.reset_ai_policy(cursor, 1)

        # update_settings: cover both feature-flag paths without depending on .env.
        for byo_enabled in (False, True):
            with self.subTest(byo_enabled=byo_enabled), patch(
                "app.services.projects.repository.project_byo_enabled",
                return_value=byo_enabled,
            ):
                repo, conn, cursor = self._make_repo()
                cursor.fetchone.side_effect = (
                    [(False, 0)] if byo_enabled else []  # lock_ai_policy
                ) + [
                    (1, "Manager"),  # _require_project_manager
                    None,  # duplicate name check
                    (1, "Beta", "srv-1", "Discord", False, 30, False, 60, 200, 30, 1440, 2),
                ]
                cursor.rowcount = 1
                updated = repo.update_settings(1, 5, {"name": "Beta"})
                self.assertEqual(updated["name"], "Beta")
                self.assertEqual(updated["platform"], "Discord")
                self.assertEqual(updated["member_count"], 2)
                self.assertEqual(cursor.fetchone.call_count, 4 if byo_enabled else 3)
                conn.commit.assert_called_once()
                conn.rollback.assert_not_called()


if __name__ == "__main__":
    unittest.main()
