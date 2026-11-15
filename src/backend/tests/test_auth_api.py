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
from app.services.auth_services import (
    AuthError,
    AuthService,
    generate_avatar_color,
    get_initials,
    hash_password,
    verify_password,
)


class AuthApiTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.mock_service = MagicMock(spec=AuthService)
        self.app.dependency_overrides[get_auth_service] = lambda: self.mock_service
        self.client = TestClient(self.app)

    def test_login_success(self):
        user_info = MemberResponse(
            id="u_1",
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
        self.mock_service.login.side_effect = AuthError(401, "Tài khoản không tồn tại!")
        response = self.client.post(
            "/api/auth/login",
            json={"username": "unknown", "password": "password123"},
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["detail"], "Tài khoản không tồn tại!")

    def test_register_success(self):
        user_info = MemberResponse(
            id="u_2",
            name="newuser",
            fullName="New User",
            initials="NU",
            avatarColor="#3A0CA3",
        )
        self.mock_service.register.return_value = RegisterResponse(user=user_info)

        response = self.client.post(
            "/api/auth/register",
            json={
                "name": "newuser",
                "password": "password123",
                "full_name": "New User",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user"]["name"], "newuser")

    def test_update_profile(self):
        user_info = MemberResponse(
            id="u_1",
            name="testuser",
            fullName="Updated Name",
            initials="UN",
            avatarColor="#4361EE",
        )
        self.mock_service.update_profile.return_value = user_info

        response = self.client.put(
            "/api/auth/profile/u_1",
            json={"full_name": "Updated Name"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["fullName"], "Updated Name")

    def test_reset_password(self):
        self.mock_service.reset_password.return_value = ResetPasswordResponse(
            message="Đặt lại mật khẩu thành công!"
        )

        response = self.client.post(
            "/api/auth/reset-password",
            json={"username": "testuser", "new_password": "newpassword123"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("thành công", response.json()["message"])

    def test_check_username_exist(self):
        self.mock_service.check_username_exist.return_value = True

        response = self.client.get("/api/auth/check-username?username=testuser")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json())


class AuthHelpersTests(unittest.TestCase):
    def test_password_hashing_and_verification(self):
        pw = "MySecurePassword123!"
        hashed = hash_password(pw)
        self.assertTrue(hashed.startswith(("$2a$", "$2b$")))
        self.assertTrue(verify_password(pw, hashed))
        self.assertFalse(verify_password("wrong_password", hashed))

    def test_initials_generation(self):
        self.assertEqual(get_initials("Phan Minh Tam"), "PT")
        self.assertEqual(get_initials("Minh Tam"), "MT")
        self.assertEqual(get_initials("Tam"), "T")
        self.assertEqual(get_initials(""), "?")

    def test_avatar_color(self):
        color1 = generate_avatar_color("user1")
        color2 = generate_avatar_color("user1")
        self.assertEqual(color1, color2)
        self.assertTrue(color1.startswith("#"))


if __name__ == "__main__":
    unittest.main()
