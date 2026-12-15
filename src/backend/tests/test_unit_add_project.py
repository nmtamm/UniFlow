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


if __name__ == "__main__":
    unittest.main()
