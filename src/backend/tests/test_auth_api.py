import unittest
from unittest.mock import MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.auth_router import get_auth_service, router
from app.schemas.auth import (
    LoginRequest,
    LoginResponse,
    MemberResponse,
    RegisterRequest,
    RegisterResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
    UpdateProfileRequest,
)
from app.services.auth.service import (
    AuthError,
    AuthService,
)
from app.services.auth.repository import AuthRepository
from app.utils.auth_token import create_access_token


class AuthApiTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.mock_service = MagicMock(spec=AuthService)
        self.app.dependency_overrides[get_auth_service] = lambda: self.mock_service
        self.client = TestClient(self.app)

    def test_login_success(self):
        user_info = MemberResponse(
            id=1,
            name="testuser",
            fullName="Test User",
            initials="TU",
            avatarColor="#4361EE",
        )
        self.mock_service.login.return_value = LoginResponse(user=user_info)

        response = self.client.post(
            "/api/auth/login",
            json={"username": "testuser", "password": "password123"},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["user"]["name"], "testuser")
        self.assertEqual(data["user"]["fullName"], "Test User")

    def test_login_unauthorized(self):
        self.mock_service.login.side_effect = AuthError(401, "Account does not exist.")
        response = self.client.post(
            "/api/auth/login",
            json={"username": "unknown", "password": "password123"},
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["detail"], "Account does not exist.")

    def test_register_success(self):
        user_info = MemberResponse(
            id=2,
            name="newuser",
            fullName="New User",
            initials="NU",
            avatarColor="#3A0CA3",
        )
        self.mock_service.register.return_value = RegisterResponse(user=user_info)

        response = self.client.post(
            "/api/auth/register",
            json={
                "username": "newuser",
                "password": "password123",
                "full_name": "New User",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user"]["name"], "newuser")

    def test_update_profile(self):
        user_info = MemberResponse(
            id=1,
            name="testuser",
            fullName="Updated Name",
            initials="UN",
            avatarColor="#4361EE",
        )
        self.mock_service.update_profile.return_value = user_info

        response = self.client.put(
            "/api/users/1",
            headers={"Authorization": f"Bearer {create_access_token(1)}"},
            json={"full_name": "Updated Name"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["fullName"], "Updated Name")

    def test_reset_password(self):
        self.mock_service.reset_password.return_value = ResetPasswordResponse(
            message="Password reset successfully!"
        )

        response = self.client.post(
            "/api/auth/reset-password",
            json={"username": "testuser", "new_password": "newpassword123"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("successfully", response.json()["message"])

    def test_check_username_exist(self):
        self.mock_service.check_username_exist.return_value = True

        response = self.client.get("/api/auth/check-username?username=testuser")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json())


class AuthHelpersTests(unittest.TestCase):
    def test_auth_service_owns_auth_repository_backend_by_default(self):
        service = AuthService()
        self.assertIsInstance(service.backend, AuthRepository)

    def test_password_hashing_and_verification(self):
        pw = "MySecurePassword123!"
        hashed = AuthService.hash_password(pw)
        self.assertTrue(hashed.startswith(("$2a$", "$2b$")))
        self.assertTrue(AuthService.verify_password(pw, hashed))
        self.assertFalse(AuthService.verify_password("wrong_password", hashed))

    def test_initials_generation(self):
        self.assertEqual(AuthService.get_initials("Phan Minh Tam"), "PT")
        self.assertEqual(AuthService.get_initials("Minh Tam"), "MT")
        self.assertEqual(AuthService.get_initials("Tam"), "T")
        self.assertEqual(AuthService.get_initials(""), "?")

    def test_avatar_color(self):
        color1 = AuthService.generate_avatar_color("user1")
        color2 = AuthService.generate_avatar_color("user1")
        self.assertEqual(color1, color2)
        self.assertTrue(color1.startswith("#"))


class AuthServiceRulesTests(unittest.TestCase):
    def _make_conn(self, row):
        conn = MagicMock()
        cursor = conn.cursor.return_value
        cursor.fetchone.return_value = row
        return conn, cursor

    def test_login_username_is_case_sensitive(self):
        from app.services.auth.service import AuthError

        row = MagicMock()
        row.id = 1
        row.user_name = "dtanh"
        row.password = AuthService.hash_password("Secret123!")
        row.fullname = "Doan Tuan Anh"
        conn, cursor = self._make_conn(row)
        svc = AuthService(backend=AuthRepository(connection_factory=lambda: conn))

        # Wrong casing must be rejected with 401
        with self.assertRaises(AuthError) as ctx:
            svc.login(LoginRequest(username="DTANH", password="Secret123!"))
        self.assertEqual(ctx.exception.status_code, 401)
        sql, param = cursor.execute.call_args[0]
        self.assertIn("COLLATE SQL_Latin1_General_CP1_CS_AS", sql)
        self.assertEqual(param, "DTANH")

        # Exact casing succeeds
        res = svc.login(LoginRequest(username="dtanh", password="Secret123!"))
        self.assertEqual(res.user.name, "dtanh")

    def test_change_password_checks_current_password_before_same_password(self):
        from app.schemas.auth import ChangePasswordRequest
        from app.services.auth.service import AuthError

        stored_hash = AuthService.hash_password("OldPassword12345!")
        conn, _ = self._make_conn((1, stored_hash))
        svc = AuthService(backend=AuthRepository(connection_factory=lambda: conn))

        # Even if new == current ("WrongPassword123!"), wrong current password must raise 401 first
        with self.assertRaises(AuthError) as ctx:
            svc.change_password(
                ChangePasswordRequest(
                    user_id=1,
                    current_password="WrongPassword123!",
                    new_password="WrongPassword123!",
                )
            )
        self.assertEqual(ctx.exception.status_code, 401)

        # Correct current password + same new password -> 400
        with self.assertRaises(AuthError) as ctx2:
            svc.change_password(
                ChangePasswordRequest(
                    user_id=1,
                    current_password="OldPassword12345!",
                    new_password="OldPassword12345!",
                )
            )
        self.assertEqual(ctx2.exception.status_code, 400)

    def test_reset_password_rejects_same_as_old_password(self):
        from app.services.auth.service import AuthError

        stored_hash = AuthService.hash_password("OldPassword12345!")
        conn, _ = self._make_conn((1, stored_hash, "dtanh"))
        svc = AuthService(backend=AuthRepository(connection_factory=lambda: conn))

        # Wrong username casing must raise 404
        with self.assertRaises(AuthError) as ctx_case:
            svc.reset_password(
                ResetPasswordRequest(username="DTANH", new_password="NewPassword12345!")
            )
        self.assertEqual(ctx_case.exception.status_code, 404)

        # Exact casing with same old password must raise 400
        with self.assertRaises(AuthError) as ctx:
            svc.reset_password(
                ResetPasswordRequest(username="dtanh", new_password="OldPassword12345!")
            )
        self.assertEqual(ctx.exception.status_code, 400)

    def test_check_username_exist_is_case_sensitive(self):
        from app.services.auth.service import AuthError

        conn, _ = self._make_conn((1, "dtanh"))
        svc = AuthService(backend=AuthRepository(connection_factory=lambda: conn))

        with self.assertRaises(AuthError) as ctx:
            svc.check_username_exist("DTANH")
        self.assertEqual(ctx.exception.status_code, 404)

        self.assertTrue(svc.check_username_exist("dtanh"))

    def test_delete_account_blocks_when_user_has_tasks_and_deep_cleans(self):
        from app.schemas.auth import DeleteAccountRequest
        from app.services.auth.service import AuthError

        stored_hash = AuthService.hash_password("Pass1234!")
        conn = MagicMock()
        cursor = conn.cursor.return_value
        cursor.fetchone.return_value = (1, stored_hash)
        cursor.rowcount = 1

        auth_repo = AuthRepository(connection_factory=lambda: conn)
        svc = AuthService(backend=auth_repo)
        svc.database_services.auth = auth_repo
        svc.database_services.projects = MagicMock()

        # User still has associated projects -> 409 Conflict
        svc.database_services.projects.get_projects.return_value = [{"id": 10}]
        with self.assertRaises(AuthError) as ctx:
            svc.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertEqual(ctx.exception.status_code, 409)

        # No associated projects -> delete succeeds
        svc.database_services.projects.get_projects.return_value = []
        res = svc.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertTrue(res.success)
        executed_sql = " ".join(
            call_args[0][0] for call_args in cursor.execute.call_args_list
        )
        self.assertIn("DELETE FROM [User] WHERE [id] = ?", executed_sql)

    def test_auth_router_get_service_execute_and_autocomplete(self):
        from fastapi import HTTPException
        from app.routers.auth_router import get_auth_service, execute

        app = FastAPI()
        app.include_router(router, prefix="/api")
        mock_service = MagicMock(spec=AuthService)
        app.dependency_overrides[get_auth_service] = lambda: mock_service
        client = TestClient(app)

        svc = get_auth_service()
        self.assertIsInstance(svc, AuthService)

        with self.assertRaises(HTTPException) as http_ctx:
            execute(lambda: (_ for _ in ()).throw(HTTPException(status_code=418, detail="teapot")))
        self.assertEqual(http_ctx.exception.status_code, 418)

        with self.assertRaises(HTTPException) as err_ctx:
            execute(lambda: (_ for _ in ()).throw(RuntimeError("boom")))
        self.assertEqual(err_ctx.exception.status_code, 500)

        async def _fake_query(q):
            return ["alice", "alicia"]

        mock_service.query_username = _fake_query
        resp = client.post("/api/users/autocomplete?query=ali")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), ["alice", "alicia"])

        async def _fail_query(q):
            raise AuthError(400, "bad query")

        mock_service.query_username = _fail_query
        resp_err = client.post("/api/users/autocomplete?query=ali")
        self.assertEqual(resp_err.status_code, 400)

    def test_auth_repository_methods_and_errors(self):
        import pyodbc
        from app.error.auth import AuthRepositoryUnavailable, DuplicateUsernameError

        unavailable_repo = AuthRepository(connection_factory=lambda: None)
        with self.assertRaises(AuthRepositoryUnavailable):
            with unavailable_repo.connection():
                pass

        conn = MagicMock()
        cursor = conn.cursor.return_value
        repo = AuthRepository(connection_factory=lambda: conn)

        # update_user_record validation & empty updates
        with self.assertRaises(ValueError):
            repo.update_user_record(cursor, 1, {"role": "admin"})
        self.assertFalse(repo.update_user_record(cursor, 1, {}))
        cursor.rowcount = 1
        self.assertTrue(repo.update_user_record(cursor, 1, {"fullname": "Alice"}))

        # create_user success & IntegrityError
        cursor.fetchone.return_value = (42,)
        self.assertEqual(repo.create_user("alice", "hash", "Alice"), 42)
        conn.commit.assert_called()

        cursor.execute.side_effect = pyodbc.IntegrityError("dup")
        with self.assertRaises(DuplicateUsernameError):
            repo.create_user("alice", "hash", "Alice")
        cursor.execute.side_effect = None

        # read/query helpers
        cursor.fetchone.return_value = (1, "alice")
        self.assertEqual(repo.get_profile_user(1), (1, "alice"))
        self.assertEqual(repo.get_username_user("alice"), (1, "alice"))
        self.assertTrue(repo.username_exists("alice"))
        self.assertEqual(repo.get_user_password(1), (1, "alice"))
        self.assertEqual(repo.find_username_exact("alice"), (1, "alice"))
        self.assertEqual(repo.get_user_by_username("alice"), (1, "alice"))

        cursor.rowcount = 1
        self.assertTrue(repo.update_user(1, {"fullname": "Alice B"}))

        cursor.fetchall.return_value = [("alice",), ("alicia",)]
        self.assertEqual(repo.query_username("ali"), ["alice", "alicia"])

        cursor.fetchone.return_value = (7,)
        self.assertEqual(repo.get_user_id_by_messaging_account(123, "srv-1"), 7)
        cursor.fetchone.return_value = None
        self.assertIsNone(repo.get_user_id_by_messaging_account(123, "srv-1"))

        # delete_account branches
        cursor.rowcount = 0
        self.assertFalse(repo.delete_account(1))
        conn.rollback.assert_called()

        cursor.rowcount = 1
        self.assertTrue(repo.delete_account(1))

        cursor.execute.side_effect = RuntimeError("db error")
        with self.assertRaises(RuntimeError):
            repo.delete_account(1)
        cursor.execute.side_effect = None

    def test_auth_service_edge_cases(self):
        import asyncio
        from unittest.mock import patch
        from app.error.auth import AuthRepositoryUnavailable, DuplicateUsernameError
        from app.schemas.auth import ChangePasswordRequest, DeleteAccountRequest

        backend = MagicMock()
        svc = AuthService(backend=backend)

        # _translate_backend_errors -> 503
        backend.get_login_user.side_effect = AuthRepositoryUnavailable("down")
        with self.assertRaises(AuthError) as ctx_503:
            svc.login(LoginRequest(username="alice", password="Password123!"))
        self.assertEqual(ctx_503.exception.status_code, 503)
        backend.get_login_user.side_effect = None

        # hash_password / verify_password invalid password -> 400
        with self.assertRaises(AuthError) as ctx_hash:
            AuthService.hash_password("")
        self.assertEqual(ctx_hash.exception.status_code, 400)

        with self.assertRaises(AuthError) as ctx_ver:
            AuthService.verify_password("", "hash")
        self.assertEqual(ctx_ver.exception.status_code, 400)

        # malformed bcrypt hash -> False
        self.assertFalse(AuthService.verify_password("Password123!", "$2b$12$invalid"))

        # generate_avatar_color empty seed
        self.assertEqual(AuthService.generate_avatar_color(""), AuthService.AVATAR_PALETTE[0])

        # login invalid password format -> 400
        with self.assertRaises(AuthError) as ctx_login_pw:
            svc.login(LoginRequest(username="alice", password=""))
        self.assertEqual(ctx_login_pw.exception.status_code, 400)

        # login with legacy plaintext password upgrades hash
        legacy_user = MagicMock(id=5, user_name="alice", password="Password123!", fullname="Alice")
        backend.get_login_user.return_value = legacy_user
        login_res = svc.login(LoginRequest(username="alice", password="Password123!"))
        self.assertEqual(login_res.user.id, 5)
        backend.update_user.assert_called()

        # register duplicate username -> 400
        backend.username_exists.return_value = False
        backend.create_user.side_effect = DuplicateUsernameError()
        with self.assertRaises(AuthError) as ctx_dup:
            svc.register(
                RegisterRequest(
                    username="alice",
                    password="Password123!",
                    full_name="Alice",
                )
            )
        self.assertEqual(ctx_dup.exception.status_code, 400)
        backend.create_user.side_effect = None

        # update_profile 404 & invalid user_id 400
        backend.get_profile_user.return_value = None
        with self.assertRaises(AuthError) as ctx_up_404:
            svc.update_profile("99", UpdateProfileRequest(full_name="Alice Brown"))
        self.assertEqual(ctx_up_404.exception.status_code, 404)

        with self.assertRaises(AuthError) as ctx_bad_id:
            AuthService._parse_user_id("not-an-int")
        self.assertEqual(ctx_bad_id.exception.status_code, 400)

        # check_username_exist empty -> 400
        with self.assertRaises(AuthError) as ctx_empty_u:
            svc.check_username_exist("   ")
        self.assertEqual(ctx_empty_u.exception.status_code, 400)

        # query_username & get_user_by_username 404
        backend.query_username.return_value = ["alice"]
        self.assertEqual(asyncio.run(svc.query_username("ali")), ["alice"])
        backend.get_user_by_username.return_value = None
        with self.assertRaises(AuthError) as ctx_get_u:
            svc.get_user_by_username("missing")
        self.assertEqual(ctx_get_u.exception.status_code, 404)

        # change_password empty current_password & user not found
        with self.assertRaises(AuthError) as ctx_cp_empty:
            svc.change_password(
                ChangePasswordRequest(
                    user_id=1, current_password="", new_password="NewPassword123!"
                )
            )
        self.assertEqual(ctx_cp_empty.exception.status_code, 400)

        backend.get_user_password.return_value = None
        with self.assertRaises(AuthError) as ctx_cp_404:
            svc.change_password(
                ChangePasswordRequest(
                    user_id=1,
                    current_password="OldPassword123!",
                    new_password="NewPassword123!",
                )
            )
        self.assertEqual(ctx_cp_404.exception.status_code, 404)

        # delete_account edge cases
        with self.assertRaises(AuthError) as ctx_del_pw:
            svc.delete_account("1", DeleteAccountRequest(password=""))
        self.assertEqual(ctx_del_pw.exception.status_code, 400)

        backend.get_user_password.return_value = None
        with self.assertRaises(AuthError) as ctx_del_401:
            svc.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertEqual(ctx_del_401.exception.status_code, 401)

        stored_hash = AuthService.hash_password("Pass1234!")
        backend.get_user_password.return_value = (1, stored_hash)
        svc.database_services.projects = MagicMock()
        svc.database_services.projects.get_projects.return_value = []
        svc.database_services.auth = MagicMock()
        svc.database_services.auth.delete_account.return_value = False
        with self.assertRaises(AuthError) as ctx_del_false:
            svc.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertEqual(ctx_del_false.exception.status_code, 401)

        svc.database_services.auth.delete_account.side_effect = RuntimeError("db fail")
        with self.assertRaises(AuthError) as ctx_del_500:
            svc.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertEqual(ctx_del_500.exception.status_code, 500)


if __name__ == "__main__":
    unittest.main()
