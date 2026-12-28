"""Contract tests for the project settings and membership endpoints."""

import unittest
from datetime import datetime
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pyodbc
from starlette.responses import JSONResponse

from app.routers import project_router
from app.utils.auth_token import create_access_token
from app.services.projects.repository import ProjectRepository, ProjectSettingsError
from app.utils.auth_token import get_current_user_id

SETTINGS = {
    "project_id": 1,
    "name": "UniFlow Release",
    "platform": "Discord",
    "channel": None,
    "member_count": 2,
    "auto_extract_enabled": False,
    "auto_extract_interval_minutes": 30,
    "auto_summary_enabled": False,
    "auto_summary_interval_minutes": 60,
    "max_messages_per_llm_run": 200,
    "llm_cooldown_minutes": 30,
    "reminder_interval_minutes": 1440,
}

MEMBER = {
    "user_id": 8,
    "username": "khang",
    "fullname": None,
    "messaging_account_id": "1008",
    "role": "member",
}


class ProjectSettingsApiTests(unittest.TestCase):
    """The router is user-id scoped and constructs services inline, not via DI."""

    def setUp(self):
        self.project_service = Mock()
        self.project_service.get_settings = AsyncMock(return_value=SETTINGS)
        self.project_service.update_settings = AsyncMock(return_value=SETTINGS)
        self.project_service.add_managed_project_members = AsyncMock(
            return_value=[MEMBER]
        )
        self.project_service.remove_managed_project_member = AsyncMock(return_value=None)
        self.project_service.delete_managed_project = AsyncMock(return_value=None)

        self.messaging_service = Mock()
        self.messaging_service.get_members = AsyncMock(return_value=[])
        self.messaging_service.get_telegram_admins = Mock(return_value=[])

        project_patcher = patch(
            "app.routers.project_router.ProjectService",
            return_value=self.project_service,
        )
        messaging_patcher = patch(
            "app.routers.project_router.MessagingService",
            return_value=self.messaging_service,
        )
        project_patcher.start()
        messaging_patcher.start()
        self.addCleanup(project_patcher.stop)
        self.addCleanup(messaging_patcher.stop)

        app = FastAPI()
        app.dependency_overrides[get_current_user_id] = lambda: 5
        app.include_router(project_router.router, prefix="/api")
        self.client = TestClient(app, headers={"Authorization": f"Bearer {create_access_token(5)}"})
        self.addCleanup(self.client.close)

    def test_patch_settings_maps_project_settings_error_and_rejects_mismatch(self):
        self.project_service.update_settings.side_effect = ProjectSettingsError(
            403, "Only project managers can update project settings."
        )
        forbidden = self.client.patch(
            "/api/5/projects/1/settings",
            json={"reminder_interval_minutes": 60},
        )
        self.assertEqual(forbidden.status_code, 403)
        self.assertIn("managers", forbidden.json()["detail"])

        self.project_service.update_settings.side_effect = None
        mismatch = self.client.patch(
            "/api/99/projects/1/settings",
            json={"reminder_interval_minutes": 60},
        )
        self.assertEqual(mismatch.status_code, 403)

    def test_get_settings_returns_the_contract_shape_for_the_path_user(self):
        response = self.client.get("/api/5/projects/1/settings")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), SETTINGS)
        self.project_service.get_settings.assert_awaited_once_with(1, 5)

    def test_empty_patch_returns_current_settings(self):
        response = self.client.patch("/api/5/projects/1/settings", json={})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), SETTINGS)
        self.project_service.update_settings.assert_awaited_once_with(1, 5, {})

    def test_patch_trims_name_and_rejects_invalid_fields(self):
        response = self.client.patch(
            "/api/5/projects/1/settings",
            json={"name": "  New name  ", "max_messages_per_llm_run": 100},
        )

        self.assertEqual(response.status_code, 200)
        self.project_service.update_settings.assert_awaited_once_with(
            1, 5, {"name": "New name", "max_messages_per_llm_run": 100}
        )

        self.project_service.update_settings.reset_mock()
        invalid = self.client.patch(
            "/api/5/projects/1/settings",
            json={"name": "   ", "project_id": 4},
        )
        self.assertEqual(invalid.status_code, 422)
        self.assertIsInstance(invalid.json()["detail"], list)
        self.assertTrue(invalid.json()["detail"])
        self.project_service.update_settings.assert_not_awaited()

    def test_platform_members_route_uses_the_project_bot(self):
        self.project_service.get_settings.return_value = {
            **SETTINGS,
            "server_id": "discord-server-1",
        }
        self.messaging_service.get_members.return_value = [
            {"id": "1001", "name": "new-member", "roles": []}
        ]

        response = self.client.get("/api/5/projects/1/platform-members")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(), [{"id": "1001", "name": "new-member", "roles": []}]
        )
        self.messaging_service.get_members.assert_awaited_once_with(
            "discord-server-1"
        )

    def test_platform_members_route_returns_cached_telegram_administrators(self):
        self.project_service.get_settings.return_value = {
            **SETTINGS,
            "platform": "Telegram",
            "server_id": "-100123",
        }
        admins = [
            {"id": "2001", "name": "Telegram Admin", "roles": ["administrator"]}
        ]
        self.messaging_service.get_telegram_admins.return_value = admins

        response = self.client.get("/api/5/projects/1/platform-members")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), admins)
        self.messaging_service.get_telegram_admins.assert_called_once_with(
            "-100123"
        )
        self.messaging_service.get_members.assert_not_awaited()

    def test_platform_members_route_returns_empty_live_telegram_admin_list(self):
        self.project_service.get_settings.return_value = {
            **SETTINGS,
            "platform": "Telegram",
            "server_id": "-100123",
        }
        self.messaging_service.get_telegram_admins.return_value = []

        response = self.client.get("/api/5/projects/1/platform-members")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.messaging_service.get_telegram_admins.assert_called_once_with(
            "-100123"
        )

    def test_batch_add_members_trims_values_and_returns_members(self):
        response = self.client.post(
            "/api/5/projects/1/members",
            json={"members": [{"username": "  khang ", "messaging_account_id": "  1008 "}]},
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()[0]["messaging_account_id"], "1008")
        self.project_service.add_managed_project_members.assert_awaited_once_with(
            1,
            5,
            [{"username": "khang", "messaging_account_id": "1008"}],
        )

    def test_batch_add_members_rejects_empty_list(self):
        response = self.client.post(
            "/api/5/projects/1/members", json={"members": []}
        )

        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(response.json()["detail"], list)
        self.assertTrue(response.json()["detail"])
        self.project_service.add_managed_project_members.assert_not_awaited()

    def test_only_recipient_can_respond_with_a_valid_decision(self):
        path = "/api/5/project-invitations/42/respond"
        self.project_service.respond_to_invitation = AsyncMock(return_value="accepted")
        self.assertEqual(self.client.post(path, json={"decision": "join"}).status_code, 422)
        self.assertEqual(self.client.post(
            path, json={"decision": "accept"},
            headers={"Authorization": f"Bearer {create_access_token(8)}"},
        ).status_code, 403)
        self.project_service.respond_to_invitation.assert_not_awaited()
        response = self.client.post(path, json={"decision": "accept"})
        self.assertEqual(response.json(), {"status": "accepted"})
        self.project_service.respond_to_invitation.assert_awaited_once_with(42, 5, "accept")

    def test_successful_remove_member_has_no_response_body(self):
        response = self.client.delete("/api/5/projects/1/members/8")

        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.project_service.remove_managed_project_member.assert_awaited_once_with(
            1, 5, 8
        )

    def test_remove_member_preserves_a_json_response_from_the_service(self):
        self.project_service.remove_managed_project_member.return_value = JSONResponse(
            status_code=409, content={"detail": "Manager cannot be removed."}
        )

        response = self.client.delete("/api/5/projects/1/members/8")

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {"detail": "Manager cannot be removed."})

    def test_delete_project_returns_204_and_uses_the_path_manager(self):
        response = self.client.delete("/api/5/projects/1")

        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.project_service.delete_managed_project.assert_awaited_once_with(1, 5)

    def test_delete_project_preserves_manager_and_missing_project_errors(self):
        for error, expected_status in (
            ("You do not manage this project.", 403),
            ("Project not found.", 404),
            ("The project has related data that cannot be deleted yet.", 409),
        ):
            with self.subTest(status=expected_status):
                self.project_service.delete_managed_project.return_value = JSONResponse(
                    status_code=expected_status, content={"detail": error}
                )
                response = self.client.delete("/api/5/projects/1")
                self.assertEqual(response.status_code, expected_status)
                self.assertEqual(response.json(), {"detail": error})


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
        self.invitations = []
        self.recipients = []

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
        elif "SELECT 1 FROM [Project_Invitation]" in statement:
            self.result = None
        elif "INSERT INTO [Notification] " in statement:
            self.result = (42,)
        elif statement.startswith("INSERT INTO [Project_Invitation]"):
            self.invitations.append(params)
        elif statement.startswith("INSERT INTO [Notification_User]"):
            self.recipients.append(params)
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
    def test_creation_inserts_only_the_creator_and_invites_the_other_account(self):
        from app.schemas.project import ProjectMember

        conn = Mock()
        cursor = conn.cursor.return_value
        cursor.fetchall.return_value = [(1, "Manager"), (2, "Member")]
        cursor.fetchone.side_effect = [
            (8, "khang", None), (5, "manager", None), None, (1,), None, None, (42,)
        ]
        repository = ProjectRepository(lambda: conn)
        repository.create_project_with_invitations("Alpha", "srv", "Discord", 5, [
            ProjectMember(user_name="khang", messaging_account_id="1008", role=2),
            ProjectMember(user_name="manager", messaging_account_id="1005", role=1),
        ])
        inserts = [call.args[1:] for call in cursor.execute.call_args_list
                   if "INSERT INTO [Project_Member]" in call.args[0]]
        self.assertEqual(inserts, [(1, 5, "1005", 1)])
        self.assertEqual(cursor.execute.call_args.args[1:], (42, 8))
        conn.commit.assert_called_once()

    def test_invitation_response_is_recipient_scoped_and_idempotent(self):
        for decision, result in [("accept", "accepted"), ("decline", "declined")]:
            with self.subTest(decision=decision):
                conn = Mock()
                cursor = conn.cursor.return_value
                cursor.fetchone.side_effect = [
                    None, (1, "1008", "pending"),
                    *([None, (2,)] if decision == "accept" else []),
                    (1, "1008", result), (1, "1008", result),
                ]
                repository = ProjectRepository(lambda: conn)
                with self.assertRaises(ProjectSettingsError) as missing:
                    repository.respond_to_invitation(42, 9, decision)
                self.assertEqual(missing.exception.status_code, 404)
                self.assertEqual(cursor.execute.call_args.args[1:], (42, 9))
                self.assertEqual(repository.respond_to_invitation(42, 8, decision), result)
                self.assertEqual(repository.respond_to_invitation(42, 8, decision), result)
                with self.assertRaises(ProjectSettingsError) as conflict:
                    repository.respond_to_invitation(42, 8, "decline" if decision == "accept" else "accept")
                self.assertEqual(conflict.exception.status_code, 409)
                inserts = [call.args[1:] for call in cursor.execute.call_args_list
                           if "INSERT INTO [Project_Member]" in call.args[0]]
                self.assertEqual(inserts, [(1, 8, "1008", 2)] if decision == "accept" else [])
                self.assertEqual(conn.commit.call_count, 2)
                self.assertEqual(conn.rollback.call_count, 2)

    def test_batch_member_add_only_invites_and_commits(self):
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
        self.assertEqual(conn.cursor_instance.inserts, [])
        self.assertEqual(conn.cursor_instance.invitations, [(42, 1, 8, 5, "1008")])
        self.assertEqual(conn.cursor_instance.recipients, [(42, 8)])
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

    def test_project_latest_timestamp_updates_use_naive_utc_datetime(self):
        for method_name, column_name in (
            ("update_latest_extraction_time", "[latest_extraction_time]"),
            ("update_latest_summarization_time", "[latest_summarization_time]"),
            ("update_latest_reminder_time", "[latest_reminder_time]"),
        ):
            with self.subTest(method=method_name):
                conn = Mock()
                conn.cursor.return_value.rowcount = 1
                repository = ProjectRepository(lambda: conn)

                getattr(repository, method_name)("srv-1")

                sql, value, server_id = conn.cursor.return_value.execute.call_args.args
                self.assertIn(f"{column_name} = ?", sql)
                self.assertIsInstance(value, datetime)
                self.assertIsNone(value.tzinfo)
                self.assertEqual(server_id, "srv-1")
                conn.commit.assert_called_once_with()
                conn.close.assert_called_once_with()


class ProjectSettingsAdditionalCoverageTests(unittest.TestCase):
    def test_project_ai_run_routes_helpers_and_error_paths(self):
        import asyncio
        from datetime import datetime, timedelta, timezone
        from fastapi import HTTPException, Response
        from app.routers.project_ai_run_routes import (
            get_project_ai_caller,
            get_project_runs,
            run_project_ai,
        )

        self.assertIsNotNone(get_project_runs())
        with patch("app.routers.project_ai_run_routes.project_byo_enabled", return_value=False):
            self.assertIsNone(get_project_ai_caller(None))

        runs = Mock()
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        runs.now.return_value = now
        response = Response()

        # ProjectSettingsError with code
        runs.run = AsyncMock(side_effect=ProjectSettingsError(409, "busy", code="BUSY"))
        err_resp = asyncio.run(run_project_ai(runs, response, 1, "summary", 5, 5))
        self.assertEqual(err_resp.status_code, 409)
        self.assertIn(b"BUSY", err_resp.body)

        # Unexpected exception -> 503
        runs.run = AsyncMock(side_effect=RuntimeError("boom"))
        with self.assertRaises(HTTPException) as ctx_503:
            asyncio.run(run_project_ai(runs, response, 1, "summary", 5, 5))
        self.assertEqual(ctx_503.exception.status_code, 503)

        # Outcome with retry_at sets Retry-After
        outcome = Mock(status="deferred", message="wait", reason="busy", retry_at=now + timedelta(seconds=12))
        runs.run = AsyncMock(return_value=outcome)
        res = asyncio.run(run_project_ai(runs, response, 1, "summary", 5, 5))
        self.assertEqual(res["status"], "deferred")
        self.assertEqual(response.headers["Retry-After"], "12")

    def test_project_repository_remaining_queries_and_updates(self):
        from unittest.mock import MagicMock
        from app.schemas.project import AutoServiceStatus

        conn = MagicMock()
        cursor = conn.cursor.return_value
        conn.__enter__ = MagicMock(return_value=conn)
        conn.__exit__ = MagicMock(return_value=False)
        cursor.__enter__ = MagicMock(return_value=cursor)
        cursor.__exit__ = MagicMock(return_value=False)
        repo = ProjectRepository(lambda: conn)

        cursor.rowcount = 1
        self.assertTrue(repo.add_project_member(1, 2, "m-2", 2))
        cursor.fetchone.return_value = (10,)
        self.assertEqual(repo.add_project("Alpha", "srv-1", "Discord"), 10)
        cursor.fetchall.return_value = [(1, "Manager")]
        self.assertEqual(len(repo.get_roles()), 1)
        cursor.fetchone.return_value = (10,)
        self.assertEqual(repo.get_project_id("srv-1"), 10)
        cursor.fetchall.return_value = [(2, "alice", "Alice", "m-2", "pc-2", "Manager")]
        self.assertEqual(len(repo.get_project_members(10)), 1)
        self.assertEqual(repo.get_private_channel_ids(10), ["pc-2"])
        cursor.fetchall.return_value = [(10, "Alpha", "Discord")]
        self.assertEqual(len(repo.get_projects(2)), 1)
        cursor.fetchone.return_value = ("Manager",)
        self.assertEqual(repo.get_role(2, 10), "Manager")
        cursor.fetchall.return_value = [(10, "Alpha", "Discord")]
        cursor.fetchone.return_value = ("Manager",)
        self.assertEqual(len(repo.get_managed_projects(2)), 1)
        cursor.fetchone.return_value = (2,)
        self.assertEqual(repo.get_manager_id(2, 10), 2)
        cursor.fetchall.return_value = [(10,)]
        self.assertEqual(repo.get_unread_project_ids(2), [10])
        repo.mark_project_reminders_read(2, 10)
        cursor.fetchall.return_value = [
            (10, "Alpha", "srv-1", "Discord", None, None, 60, 30, 30, None, 1440, "idle", "completed", False, True, 200)
        ]
        self.assertEqual(repo.get_project(10).id, 10)
        repo.update_project_summarization_status(10, AutoServiceStatus.IDLE)
        repo.update_project_extraction_status(10, AutoServiceStatus.COMPLETED)
        repo.update_private_channel_id(2, 10, "pc-9")
        repo.update_server_id("srv-1", "srv-2")

    def test_project_service_and_router_remaining_paths(self):
        import asyncio
        from app.schemas.project import AutoServiceStatus, Project, ProjectMember
        from app.services.projects.service import ProjectService

        backend = Mock()
        svc = ProjectService(backend=backend)
        svc.database_services = Mock()
        svc.database_services.auth.get_user_by_username.return_value = (10, "mgr")
        backend.add_project.return_value = 1
        backend.add_project_member.return_value = True
        backend.get_manager_id.return_value = 10
        svc.database_services.messaging.delete_temp_discord_servers.return_value = True
        asyncio.run(svc.add_project("A", "s", "Discord", [ProjectMember(user_name="mgr", messaging_account_id="1", role=1)], 10))

        backend.get_roles.return_value = []
        asyncio.run(svc.get_roles())
        backend.get_project_id.return_value = 1
        self.assertTrue(asyncio.run(svc.check_project_existence("s")))
        backend.get_projects.return_value = []
        asyncio.run(svc.get_projects(1))
        backend.get_role.return_value = "Manager"
        asyncio.run(svc.require_manager(1, 1))
        backend.get_project_members.return_value = [{"user_id": 1}]
        self.assertEqual(asyncio.run(svc.get_project_member_ids(1)), [1])
        backend.get_project.return_value = Project(id=1, name="A", server_id="s", platform="Discord")
        self.assertTrue(asyncio.run(svc.llm_call_enabled(1)))
        asyncio.run(svc.update_latest_reminder_time("s"))
        asyncio.run(svc.update_project_summarization_status(1, AutoServiceStatus.IDLE))
        asyncio.run(svc.update_project_extraction_status(1, AutoServiceStatus.IDLE))
        asyncio.run(svc.update_private_channel_id(1, 1, "c"))
        asyncio.run(svc.get_private_channels_ids(1))
        asyncio.run(svc.update_server_id("a", "b"))
        asyncio.run(svc.get_all_projects())

        app = FastAPI()
        app.include_router(project_router.router, prefix="/api")
        client = TestClient(app)
        with patch("app.routers.project_router.ProjectService", return_value=svc):
            svc.get_projects = AsyncMock(return_value=[])
            self.assertEqual(client.get("/api/1/projects").status_code, 200)
            svc.get_role = AsyncMock(return_value="Manager")
            self.assertEqual(client.get("/api/1/projects/1/role").status_code, 200)
            svc.get_project_member_ids = AsyncMock(return_value=[1])
            self.assertEqual(client.get("/api/1/projects/1/member-ids").status_code, 200)
            svc.get_project_members = AsyncMock(return_value=[])
            self.assertEqual(client.get("/api/1/projects/1/members").status_code, 200)
            svc.check_project_existence = AsyncMock(return_value=True)
            self.assertEqual(client.get("/api/1/projects/check-existence", params={"server_id": "s"}).status_code, 200)
            svc.update_server_id = AsyncMock(return_value=None)
            self.assertEqual(client.post("/api/projects/update-server-id", json={"old_server_id": "a", "new_server_id": "b"}).status_code, 200)
            svc.get_roles = AsyncMock(return_value=[])
            self.assertEqual(client.get("/api/roles").status_code, 200)
            svc.get_projects = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.get("/api/1/projects").status_code, 500)
            svc.get_role = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.get("/api/1/projects/1/role").status_code, 500)
            svc.get_project_member_ids = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.get("/api/1/projects/1/member-ids").status_code, 500)
            svc.get_project_members = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.get("/api/1/projects/1/members").status_code, 500)
            svc.check_project_existence = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.get("/api/1/projects/check-existence", params={"server_id": "s"}).status_code, 500)
            svc.update_server_id = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.post("/api/projects/update-server-id", json={"old_server_id": "a", "new_server_id": "b"}).status_code, 500)
            svc.get_roles = AsyncMock(side_effect=RuntimeError("db"))
            self.assertEqual(client.get("/api/roles").status_code, 500)
            svc.add_project = AsyncMock(return_value=None)
            self.assertEqual(
                client.post(
                    "/api/1/projects",
                    headers={"Authorization": f"Bearer {create_access_token(1)}"},
                    params={"name": "A", "server_id": "s", "platform": "Discord"},
                    json={"members": [{"user_name": "u", "messaging_account_id": "1", "role": 1}]},
                ).status_code,
                200,
            )

    def test_project_service_and_repository_error_branches(self):
        import asyncio
        from datetime import timedelta, timezone
        from unittest.mock import MagicMock
        from app.error.project import ProjectError
        from app.schemas.project import AutoServiceStatus, Project, ProjectMember
        from app.services.projects.service import ProjectService

        backend = MagicMock()
        svc = ProjectService(backend=backend)
        svc.database_services = MagicMock()

        with self.assertRaises(ProjectError):
            asyncio.run(svc.add_project("A", "s", "slack", [], 1))

        backend.create_project_with_invitations.side_effect = ProjectError(404, "User not found.")
        with self.assertRaises(ProjectError):
            asyncio.run(svc.add_project("A", "s", "Discord", [], 1))
        backend.create_project_with_invitations.side_effect = None
        svc.database_services.messaging.delete_temp_telegram_groups.return_value = True
        asyncio.run(svc.add_project("A", "s", "Telegram", [ProjectMember(user_name="u", messaging_account_id="1", role=1)], 1))

        backend.get_role.return_value = "Member"
        with self.assertRaises(ProjectError):
            asyncio.run(svc.require_manager(1, 1))

        backend.get_project.return_value = None
        with self.assertRaises(ProjectError):
            asyncio.run(svc.llm_call_enabled(1))

        recent = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        backend.get_project.return_value = Project(
            id=1, name="A", server_id="s", platform="Discord",
            llm_cooldown_minutes=30, latest_extraction_time=recent,
        )
        self.assertFalse(asyncio.run(svc.llm_call_enabled(1)))

        conn = MagicMock()
        cursor = conn.cursor.return_value
        conn.__enter__ = MagicMock(return_value=conn)
        conn.__exit__ = MagicMock(return_value=False)
        cursor.__enter__ = MagicMock(return_value=cursor)
        cursor.__exit__ = MagicMock(return_value=False)
        repo = ProjectRepository(lambda: conn)
        cursor.execute.side_effect = RuntimeError("db")
        self.assertFalse(repo.add_project_member(1, 2, "m", 2))
        self.assertIsNone(repo.add_project("A", "s", "Discord"))
        repo.get_roles()
        repo.get_project_id("s")
        repo.get_project_members(1)
        repo.get_role(1, 1)
        repo.get_manager_id(1, 1)
        repo.get_unread_project_ids(1)
        repo.mark_project_reminders_read(1, 1)
        repo.get_all_projects()
        repo.update_project_summarization_status(1, AutoServiceStatus.IDLE)
        repo.update_project_extraction_status(1, AutoServiceStatus.IDLE)
        repo.update_private_channel_id(1, 1, "c")
        repo.update_server_id("a", "b")
        with self.assertRaises(RuntimeError):
            repo.get_projects(1)
