"""Contract tests for the project settings and membership endpoints."""

import unittest
from unittest.mock import AsyncMock, Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pyodbc

from app.routers import project_router
from app.services.projects.repository import ProjectRepository, ProjectSettingsError
from app.utils.auth_token import create_access_token

SETTINGS = {
    "project_id": 1,
    "name": "UniFlow Release",
    "platform": "Discord",
    "channel": None,
    "member_count": 2,
    "auto_extract_enabled": False,
    "extract_interval_minutes": 30,
    "auto_summary_enabled": False,
    "summary_interval_minutes": 60,
    "max_messages_per_llm_run": 200,
    "llm_cooldown_minutes": 30,
    "reminder_interval_minutes": 1440,
}


class ProjectSettingsApiTests(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.service.get_settings.return_value = SETTINGS
        self.service.update_settings.return_value = SETTINGS
        self.service.get_managed_project_members.return_value = [
            {
                "user_id": 5,
                "username": "manager",
                "fullname": "Project Manager",
                "messaging_account_id": "1005",
                "role": "manager",
            }
        ]
        self.service.add_managed_project_member.return_value = {
            "user_id": 8,
            "username": "khang",
            "fullname": None,
            "messaging_account_id": "1008",
            "role": "member",
        }
        self.service.add_managed_project_members.return_value = [
            {
                "user_id": 8,
                "username": "khang",
                "fullname": None,
                "messaging_account_id": "1008",
                "role": "member",
            }
        ]
        app = FastAPI()
        app.include_router(project_router.router, prefix="/api")
        app.dependency_overrides[project_router.get_project_service] = (
            lambda: self.service
        )
        self.client = TestClient(app)
        self.headers = {
            "Authorization": f"Bearer {create_access_token(5)}",
        }
        self.addCleanup(self.client.close)

    def test_settings_requires_a_valid_bearer_token(self):
        response = self.client.get("/api/projects/1/settings")

        self.assertEqual(response.status_code, 401)
        self.service.get_settings.assert_not_called()

    def test_manager_access_errors_keep_the_contract_status_and_detail(self):
        self.service.get_settings.side_effect = ProjectSettingsError(
            403, "You do not manage this project."
        )

        forbidden = self.client.get("/api/projects/1/settings", headers=self.headers)
        self.assertEqual(forbidden.status_code, 403)
        self.assertEqual(
            forbidden.json(), {"detail": "You do not manage this project."}
        )

        self.service.get_settings.side_effect = ProjectSettingsError(
            404, "Project not found."
        )
        missing = self.client.get("/api/projects/1/settings", headers=self.headers)
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json(), {"detail": "Project not found."})

    def test_get_settings_returns_the_contract_shape_for_the_token_user(self):
        response = self.client.get("/api/projects/1/settings", headers=self.headers)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), SETTINGS)
        self.service.get_settings.assert_called_once_with(1, 5)

    def test_empty_patch_returns_current_settings(self):
        response = self.client.patch(
            "/api/projects/1/settings", headers=self.headers, json={}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), SETTINGS)
        self.service.update_settings.assert_called_once_with(1, 5, {})

    def test_get_members_returns_member_roles(self):
        response = self.client.get("/api/projects/1/members", headers=self.headers)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[0]["role"], "manager")
        self.service.get_managed_project_members.assert_called_once_with(1, 5)

    def test_platform_members_route_uses_the_project_bot(self):
        self.service.get_settings.return_value = {
            **SETTINGS,
            "server_id": "discord-server-1",
        }
        messaging = Mock()
        messaging.get_members = AsyncMock(
            return_value=[{"id": "1001", "name": "new-member", "roles": []}]
        )
        self.client.app.dependency_overrides[project_router.get_messaging_service] = (
            lambda: messaging
        )

        response = self.client.get(
            "/api/projects/1/platform-members", headers=self.headers
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(), [{"id": "1001", "name": "new-member", "roles": []}]
        )
        messaging.get_members.assert_awaited_once_with("discord-server-1")

    def test_platform_members_route_returns_cached_telegram_administrators(self):
        self.service.get_settings.return_value = {
            **SETTINGS,
            "platform": "Telegram",
            "server_id": "-100123",
        }
        messaging = Mock()
        messaging.get_telegram_admins.return_value = [
            {"id": "2001", "name": "Telegram Admin", "roles": ["administrator"]}
        ]
        self.client.app.dependency_overrides[project_router.get_messaging_service] = (
            lambda: messaging
        )

        response = self.client.get(
            "/api/projects/1/platform-members", headers=self.headers
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [{"id": "2001", "name": "Telegram Admin", "roles": ["administrator"]}],
        )
        messaging.get_telegram_admins.assert_called_once_with("-100123")
        messaging.get_members.assert_not_called()

    def test_platform_members_route_returns_empty_live_telegram_admin_list(self):
        self.service.get_settings.return_value = {
            **SETTINGS,
            "platform": "Telegram",
            "server_id": "-100123",
        }
        messaging = Mock()
        messaging.get_telegram_admins.return_value = []
        self.client.app.dependency_overrides[project_router.get_messaging_service] = (
            lambda: messaging
        )

        response = self.client.get(
            "/api/projects/1/platform-members", headers=self.headers
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        messaging.get_telegram_admins.assert_called_once_with("-100123")

    def test_patch_trims_name_and_rejects_invalid_fields(self):
        response = self.client.patch(
            "/api/projects/1/settings",
            headers=self.headers,
            json={"name": "  New name  ", "max_messages_per_llm_run": 100},
        )

        self.assertEqual(response.status_code, 200)
        self.service.update_settings.assert_called_once_with(
            1, 5, {"name": "New name", "max_messages_per_llm_run": 100}
        )

        self.service.update_settings.reset_mock()
        invalid = self.client.patch(
            "/api/projects/1/settings",
            headers=self.headers,
            json={"name": "   ", "project_id": 4},
        )
        self.assertEqual(invalid.status_code, 422)
        self.assertIsInstance(invalid.json()["detail"], str)
        self.service.update_settings.assert_not_called()

    def test_add_member_trims_both_identifiers(self):
        response = self.client.post(
            "/api/projects/1/members",
            headers=self.headers,
            json={
                "username": "  khang ",
                "messaging_account_id": "  123456 ",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["role"], "member")
        self.service.add_managed_project_member.assert_called_once_with(
            1, 5, "khang", "123456"
        )

    def test_add_member_requires_messaging_account_id(self):
        response = self.client.post(
            "/api/projects/1/members",
            headers=self.headers,
            json={"username": "khang"},
        )

        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(response.json()["detail"], str)
        self.service.add_managed_project_member.assert_not_called()

    def test_batch_add_members_trims_values_and_returns_members(self):
        response = self.client.post(
            "/api/projects/1/members/batch",
            headers=self.headers,
            json={
                "members": [{"username": "  khang ", "messaging_account_id": "  1008 "}]
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()[0]["messaging_account_id"], "1008")
        self.service.add_managed_project_members.assert_called_once_with(
            1,
            5,
            [{"username": "khang", "messaging_account_id": "1008"}],
        )

    def test_batch_add_members_rejects_empty_list(self):
        response = self.client.post(
            "/api/projects/1/members/batch",
            headers=self.headers,
            json={"members": []},
        )

        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(response.json()["detail"], str)
        self.service.add_managed_project_members.assert_not_called()

    def test_successful_delete_has_no_response_body(self):
        response = self.client.delete("/api/projects/1/members/8", headers=self.headers)

        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")

    def test_delete_project_requires_authentication(self):
        response = self.client.delete("/api/projects/1")

        self.assertEqual(response.status_code, 401)
        self.service.delete_managed_project.assert_not_called()

    def test_delete_project_returns_204_and_uses_authenticated_manager(self):
        response = self.client.delete("/api/projects/1", headers=self.headers)

        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.service.delete_managed_project.assert_called_once_with(1, 5)

    def test_delete_project_preserves_manager_and_missing_project_errors(self):
        for error, expected_status in (
            (ProjectSettingsError(403, "You do not manage this project."), 403),
            (ProjectSettingsError(404, "Project not found."), 404),
            (
                ProjectSettingsError(
                    409, "The project has related data that cannot be deleted yet."
                ),
                409,
            ),
        ):
            with self.subTest(status=expected_status):
                self.service.delete_managed_project.side_effect = error
                response = self.client.delete(
                    "/api/projects/1", headers=self.headers
                )
                self.assertEqual(response.status_code, expected_status)
                self.assertEqual(response.json(), {"detail": error.detail})
        self.service.delete_managed_project.side_effect = None

    def test_delete_project_rejects_nonpositive_id_with_contract_error_shape(self):
        response = self.client.delete("/api/projects/0", headers=self.headers)

        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(response.json()["detail"], str)
        self.service.delete_managed_project.assert_not_called()


class ScriptedCursor:
    def __init__(
        self,
        target_role="Member",
        project_exists=True,
        delete_error=None,
        manager_role="Manager",
    ):
        self.target_role = target_role
        self.project_exists = project_exists
        self.delete_error = delete_error
        self.manager_role = manager_role
        self.result = None
        self.statements = []

    def execute(self, query, *params):
        statement = " ".join(query.split())
        self.statements.append((statement, params))
        if "SELECT p.[id], r.[name]" in statement:
            role = (
                self.manager_role
                if "WITH (UPDLOCK, HOLDLOCK)" in statement
                else "Manager"
            )
            self.result = (1, role) if self.project_exists else None
        elif "SELECT r.[name]" in statement and "UPDLOCK" in statement:
            self.result = (self.target_role,)
        elif statement.startswith("DELETE FROM [Project_Member]"):
            self.result = None
        elif statement.startswith("DELETE FROM [Project]"):
            if self.delete_error is not None:
                raise self.delete_error
            self.result = None
        else:
            raise AssertionError(f"Unexpected SQL: {statement}")
        return self

    def fetchone(self):
        result, self.result = self.result, None
        return result


class ScriptedConnection:
    def __init__(
        self,
        target_role="Member",
        project_exists=True,
        delete_error=None,
        manager_role="Manager",
    ):
        self.cursor_instance = ScriptedCursor(
            target_role,
            project_exists=project_exists,
            delete_error=delete_error,
            manager_role=manager_role,
        )
        self.commits = 0
        self.rollbacks = 0
        self.closed = False

    def cursor(self):
        return self.cursor_instance

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def close(self):
        self.closed = True


class BatchInsertCursor:
    def __init__(self):
        self.result = None
        self.inserts = []

    def execute(self, query, *params):
        statement = " ".join(query.split())
        if "SELECT p.[id], r.[name]" in statement:
            self.result = (1, "Manager")
        elif "SELECT [id] FROM [Role]" in statement:
            self.result = (2,)
        elif "FROM [User]" in statement:
            username = params[0]
            self.result = (8, "khang", None) if username == "khang" else None
        elif "SELECT 1 FROM [Project_Member]" in statement:
            self.result = None
        elif statement.startswith("INSERT INTO [Project_Member]"):
            self.inserts.append(params)
            self.result = None
        else:
            raise AssertionError(f"Unexpected SQL: {statement}")
        return self

    def fetchone(self):
        result, self.result = self.result, None
        return result


class BatchInsertConnection:
    def __init__(self):
        self.cursor_instance = BatchInsertCursor()
        self.commits = 0
        self.rollbacks = 0
        self.closed = False

    def cursor(self):
        return self.cursor_instance

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def close(self):
        self.closed = True


class ProjectSettingsRepositoryTests(unittest.TestCase):
    def test_batch_member_add_inserts_as_member_and_commits(self):
        conn = BatchInsertConnection()
        repository = ProjectRepository(lambda: conn)

        added = repository.add_managed_project_members(
            1, 5, [{"username": "khang", "messaging_account_id": "1008"}]
        )

        self.assertEqual(
            added,
            [
                {
                    "user_id": 8,
                    "username": "khang",
                    "fullname": None,
                    "messaging_account_id": "1008",
                    "role": "member",
                }
            ],
        )
        self.assertEqual(conn.cursor_instance.inserts, [(1, 8, "1008", 2)])
        self.assertEqual(conn.commits, 1)
        self.assertEqual(conn.rollbacks, 0)
        self.assertTrue(conn.closed)

    def test_batch_member_add_is_atomic(self):
        conn = BatchInsertConnection()
        repository = ProjectRepository(lambda: conn)

        with self.assertRaises(ProjectSettingsError) as raised:
            repository.add_managed_project_members(
                1,
                5,
                [
                    {"username": "khang", "messaging_account_id": "1008"},
                    {"username": "missing", "messaging_account_id": "1009"},
                ],
            )

        self.assertEqual(raised.exception.status_code, 404)
        self.assertEqual(conn.cursor_instance.inserts, [])
        self.assertEqual(conn.commits, 0)
        self.assertEqual(conn.rollbacks, 1)
        self.assertTrue(conn.closed)

    def test_manager_membership_cannot_be_removed(self):
        conn = ScriptedConnection(target_role="Manager")
        repository = ProjectRepository(lambda: conn)

        with self.assertRaises(ProjectSettingsError) as raised:
            repository.remove_managed_project_member(1, 5, 6)

        self.assertEqual(raised.exception.status_code, 409)
        self.assertFalse(
            any(
                "FROM [Task]" in statement
                for statement, _ in conn.cursor_instance.statements
            )
        )
        self.assertEqual(conn.commits, 0)
        self.assertEqual(conn.rollbacks, 1)

    def test_member_with_tasks_can_be_removed(self):
        conn = ScriptedConnection()
        repository = ProjectRepository(lambda: conn)

        repository.remove_managed_project_member(1, 5, 8)

        self.assertFalse(
            any("FROM [Task]" in statement for statement, _ in conn.cursor_instance.statements)
        )
        self.assertTrue(
            any(
                statement.startswith("DELETE FROM [Project_Member]")
                for statement, _ in conn.cursor_instance.statements
            )
        )
        self.assertEqual(conn.commits, 1)
        self.assertEqual(conn.rollbacks, 0)
        self.assertTrue(conn.closed)

    def test_delete_project_deletes_project_under_manager_transaction(self):
        conn = ScriptedConnection(target_role="Manager")
        repository = ProjectRepository(lambda: conn)

        repository.delete_managed_project(1, 5)

        statements = conn.cursor_instance.statements
        self.assertIn("WITH (UPDLOCK, HOLDLOCK)", statements[0][0])
        self.assertEqual(statements[0][1], (5, 1))
        self.assertEqual(statements[1], ("DELETE FROM [Project] WHERE [id] = ?", (1,)))
        self.assertEqual(conn.commits, 1)
        self.assertEqual(conn.rollbacks, 0)
        self.assertTrue(conn.closed)

    def test_delete_project_rejects_non_manager_and_missing_project(self):
        for conn, expected_status in (
            (ScriptedConnection(manager_role="Member"), 403),
            (ScriptedConnection(project_exists=False), 404),
        ):
            with self.subTest(status=expected_status):
                repository = ProjectRepository(lambda: conn)
                with self.assertRaises(ProjectSettingsError) as raised:
                    repository.delete_managed_project(1, 5)
                self.assertEqual(raised.exception.status_code, expected_status)
                self.assertEqual(conn.commits, 0)
                self.assertEqual(conn.rollbacks, 1)
                self.assertTrue(conn.closed)

    def test_delete_project_maps_integrity_conflict_to_409(self):
        conn = ScriptedConnection(
            target_role="Manager",
            delete_error=pyodbc.IntegrityError("23000", "foreign key conflict 547"),
        )
        repository = ProjectRepository(lambda: conn)

        with self.assertRaises(ProjectSettingsError) as raised:
            repository.delete_managed_project(1, 5)

        self.assertEqual(raised.exception.status_code, 409)
        self.assertIn("related data", raised.exception.detail)
        self.assertEqual(conn.commits, 0)
        self.assertEqual(conn.rollbacks, 1)
        self.assertTrue(conn.closed)
