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
            "/api/auth/profile/u_1",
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
        # First call: user exists; second call: task count = 1
        cursor.fetchone.side_effect = [(1, stored_hash), (1,)]
        svc = AuthService(backend=AuthRepository(connection_factory=lambda: conn))

        with self.assertRaises(AuthError) as ctx:
            svc.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertEqual(ctx.exception.status_code, 409)

        # Now task count = 0 -> deep delete succeeds
        conn2 = MagicMock()
        cursor2 = conn2.cursor.return_value
        cursor2.fetchone.side_effect = [(1, stored_hash), (0,)]
        svc2 = AuthService(backend=AuthRepository(connection_factory=lambda: conn2))
        res = svc2.delete_account("1", DeleteAccountRequest(password="Pass1234!"))
        self.assertTrue(res.success)
        executed_sql = " ".join(call_args[0][0] for call_args in cursor2.execute.call_args_list)
        self.assertIn("[Notification_User]", executed_sql)
        self.assertIn("[Project_Member]", executed_sql)
        self.assertIn("[Temp_Discord_Server]", executed_sql)
        self.assertIn("[Temp_Extracted_Task]", executed_sql)
        self.assertNotIn("[Reminder]", executed_sql)


if __name__ == "__main__":
    unittest.main()
