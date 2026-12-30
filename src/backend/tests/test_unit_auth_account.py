import asyncio
import json
import os
import time
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import HTTPException

from app.utils.auth_token import (
    _b64_encode,
    create_access_token,
    decode_access_token,
    get_current_user_id,
    get_project_ai_user_id,
    get_verified_user_id,
)


class AuthTokenTests(unittest.TestCase):
    def test_create_and_decode_valid_token(self):
        token = create_access_token(42, ttl_seconds=60)
        self.assertEqual(decode_access_token(token), 42)
        self.assertEqual(get_current_user_id(f"Bearer {token}"), 42)
        self.assertEqual(get_project_ai_user_id(f"Bearer {token}"), 42)
        self.assertEqual(get_verified_user_id(f"Bearer {token}"), 42)

    def test_demo_token_behavior(self):
        self.assertEqual(decode_access_token("sprint-demo-user-7", allow_demo=True), 7)
        with self.assertRaises(HTTPException):
            decode_access_token("sprint-demo-user-7", allow_demo=False)
        with self.assertRaises(HTTPException):
            decode_access_token("sprint-demo-user-bad", allow_demo=True)
        with self.assertRaises(HTTPException):
            decode_access_token("sprint-demo-user-0", allow_demo=True)

    def test_invalid_malformed_and_expired_tokens(self):
        with self.assertRaises(HTTPException) as ctx_nodot:
            decode_access_token("not-a-jwt")
        self.assertEqual(ctx_nodot.exception.status_code, 401)

        token = create_access_token(1, ttl_seconds=60)
        body, _ = token.split(".", 1)
        with self.assertRaises(HTTPException) as ctx_sig:
            decode_access_token(f"{body}.invalidsig")
        self.assertEqual(ctx_sig.exception.status_code, 401)

        # Expired token
        expired = create_access_token(1, ttl_seconds=-10)
        with self.assertRaises(HTTPException) as ctx_exp:
            decode_access_token(expired)
        self.assertEqual(ctx_exp.exception.status_code, 401)

        # Non-positive user_id
        zero_uid = create_access_token(0, ttl_seconds=60)
        with self.assertRaises(HTTPException) as ctx_uid:
            decode_access_token(zero_uid)
        self.assertEqual(ctx_uid.exception.status_code, 401)

        # Malformed payload JSON
        import hashlib, hmac
        from app.utils.auth_token import _secret_key

        bad_body = _b64_encode(b"not-json")
        bad_sig = _b64_encode(
            hmac.new(_secret_key(), bad_body.encode("ascii"), hashlib.sha256).digest()
        )
        with self.assertRaises(HTTPException) as ctx_mal:
            decode_access_token(f"{bad_body}.{bad_sig}")
        self.assertEqual(ctx_mal.exception.status_code, 401)

    def test_bearer_header_validation(self):
        for bad_header in [None, "Basic abc", "Bearer   "]:
            with self.assertRaises(HTTPException) as ctx:
                get_current_user_id(bad_header)
            self.assertEqual(ctx.exception.status_code, 401)


class DatabaseErrorTests(unittest.TestCase):
    def test_a_database_failure_reaches_the_browser_as_a_message(self):
        import pyodbc
        from fastapi.testclient import TestClient

        import app.main as main_mod
        from app.routers.project_router import get_project_service

        service = MagicMock()
        service.add_project = AsyncMock(
            side_effect=pyodbc.ProgrammingError("42S02", "Invalid object name 'Secret'")
        )
        overrides = main_mod.app.dependency_overrides
        self.addCleanup(overrides.clear)
        overrides[get_project_service] = lambda: service
        response = TestClient(main_mod.app, raise_server_exceptions=False).post(
            "/api/7/projects?name=a&server_id=b&platform=Discord",
            json={"members": []},
            headers={
                "Origin": "http://localhost:5173",
                "Authorization": f"Bearer {create_access_token(7)}",
            },
        )
        self.assertEqual(response.status_code, 500)
        # Without this header the browser hides the answer behind "Network Error".
        self.assertIn("access-control-allow-origin", response.headers)
        self.assertIn("could not complete", response.json()["detail"])
        self.assertNotIn("Secret", response.text)


class MainLifespanTests(unittest.TestCase):
    def test_lifespan_missing_secret_raises(self):
        import app.main as main_mod

        async def _run():
            with patch.dict(os.environ, {}, clear=True):
                async with main_mod.lifespan(main_mod.app):
                    pass

        with self.assertRaises(RuntimeError):
            asyncio.run(_run())

    def test_lifespan_projects_none_raises(self):
        import app.main as main_mod

        fake_project_svc = MagicMock()
        fake_project_svc.get_all_projects = AsyncMock(return_value=None)
        fake_run_repo = MagicMock()

        async def _run():
            with patch.dict(os.environ, {"AUTH_SECRET": "test-secret"}), patch.object(
                main_mod, "KeyProtection"
            ), patch.object(
                main_mod, "RunRepository", return_value=fake_run_repo
            ), patch.object(
                main_mod, "ProjectService", return_value=fake_project_svc
            ):
                async with main_mod.lifespan(main_mod.app):
                    pass

        with self.assertRaises(RuntimeError):
            asyncio.run(_run())

    def test_lifespan_startup_and_shutdown(self):
        import app.main as main_mod

        fake_project_svc = MagicMock()
        fake_project_svc.get_all_projects = AsyncMock(return_value=[{"id": 1}])
        fake_run_repo = MagicMock()
        fake_proj_sched = MagicMock()
        fake_pr_sched = MagicMock()
        fake_thread = MagicMock()
        fake_thread.is_alive.return_value = True

        fake_threading = MagicMock()
        fake_threading.Event.return_value = MagicMock()
        fake_threading.Thread.return_value = fake_thread

        async def _fake_discord():
            raise asyncio.CancelledError()

        async def _run():
            with patch.dict(
                os.environ, {"AUTH_SECRET": "test-secret"}
            ), patch.object(main_mod, "KeyProtection"), patch.object(
                main_mod, "RunRepository", return_value=fake_run_repo
            ), patch.object(
                main_mod, "ProjectService", return_value=fake_project_svc
            ), patch.object(
                main_mod, "start_discord_client", side_effect=_fake_discord
            ), patch.object(
                main_mod.client, "close", new=AsyncMock()
            ), patch.object(
                main_mod, "ProjectScheduler", return_value=fake_proj_sched
            ), patch.object(
                main_mod, "PerformanceReviewScheduler", return_value=fake_pr_sched
            ), patch.object(
                main_mod, "threading", fake_threading
            ):
                async with main_mod.lifespan(main_mod.app):
                    pass

        asyncio.run(_run())
        fake_run_repo.verify_ready.assert_called_once()
        fake_proj_sched.start.assert_called_once()
        fake_proj_sched.update_project.assert_called_once_with({"id": 1})
        fake_proj_sched.shutdown.assert_called_once()
        fake_pr_sched.start.assert_called_once()
        fake_pr_sched.shutdown.assert_called_once()


if __name__ == "__main__":
    unittest.main()
