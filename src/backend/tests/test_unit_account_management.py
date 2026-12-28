"""Unit tests for account management use cases."""

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.auth_router import get_auth_service, router
from app.schemas.auth import (
    AuthSuccessResponse,
    ChangePasswordRequest,
    DeleteAccountRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
)
from app.services.auth.service import AuthError, AuthService
from app.utils.auth_token import create_access_token


class AccountManagementApiTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.state.registration_limiter = MagicMock(
            admit=MagicMock(return_value=None)
        )
        self.service = MagicMock(spec=AuthService)
        self.service.delete_account.return_value = AuthSuccessResponse(success=True)
        self.app.dependency_overrides[get_auth_service] = lambda: self.service
        self.client = TestClient(self.app)

    def test_delete_account_requires_signed_session_and_ownership(self):
        for headers in (
            {},
            {"Authorization": "Bearer invalid"},
            {"Authorization": "Bearer sprint-demo-user-1"},
            {
                "Authorization": f"Bearer {create_access_token(1, ttl_seconds=-10)}"
            },
        ):
            response = self.client.request(
                "DELETE",
                "/api/users/1",
                headers=headers,
                json={"password": "long password here"},
            )
            self.assertEqual(response.status_code, 401)

        headers = {"Authorization": f"Bearer {create_access_token(1)}"}
        response = self.client.request(
            "DELETE",
            "/api/users/2",
            headers=headers,
            json={"password": "long password here"},
        )
        self.assertEqual(response.status_code, 403)
        self.service.delete_account.assert_not_called()

        response = self.client.request(
            "DELETE",
            "/api/users/u_1",
            headers=headers,
            json={"password": "long password here"},
        )
        self.assertEqual(response.status_code, 200)
        self.service.delete_account.assert_called_once()

    def test_profile_update_requires_valid_name_and_owner(self):
        owner_headers = {"Authorization": f"Bearer {create_access_token(1)}"}

        self.service.update_profile.side_effect = AuthError(
            400, "Full name must be at least 8 characters long."
        )
        response = self.client.put(
            "/api/users/1",
            headers=owner_headers,
            json={"full_name": "A"},
        )
        self.assertEqual(response.status_code, 400)
        self.service.update_profile.assert_called_once()

        self.service.update_profile.reset_mock()
        self.service.update_profile.side_effect = None
        response = self.client.put(
            "/api/users/2",
            headers=owner_headers,
            json={"full_name": "Alice Bob"},
        )
        self.assertEqual(response.status_code, 403)
        self.service.update_profile.assert_not_called()

    def test_change_password_requires_owner_and_valid_payload(self):
        owner_headers = {"Authorization": f"Bearer {create_access_token(1)}"}
        response = self.client.post(
            "/api/auth/change-password",
            headers=owner_headers,
            json={
                "user_id": 2,
                "current_password": "old password 123",
                "new_password": "new password 123",
            },
        )
        self.assertEqual(response.status_code, 403)
        self.service.change_password.assert_not_called()


class AccountManagementServiceTests(unittest.TestCase):
    def setUp(self):
        self.backend = MagicMock()
        self.service = AuthService(backend=self.backend)
        self.service.database_services = SimpleNamespace(
            projects=MagicMock(), auth=MagicMock()
        )

    def test_login_normal_case_and_wrong_credentials(self):
        hashed = AuthService.hash_password("current-password")
        self.backend.get_login_user.return_value = SimpleNamespace(
            id=1,
            user_name="alice",
            password=hashed,
            fullname="Alice Bob",
        )

        response = self.service.login(
            LoginRequest(username="alice", password="current-password")
        )
        self.assertEqual(response.user.id, 1)
        self.assertEqual(response.user.name, "alice")

        account = self.backend.get_login_user.return_value
        for username, record in [("alice", account), ("unknown", None)]:
            with self.subTest(username=username):
                self.backend.get_login_user.return_value = record
                with self.assertRaises(AuthError) as exc:
                    self.service.login(LoginRequest(username=username, password="wrong-password"))
                self.assertEqual(exc.exception.status_code, 401)
                self.assertEqual(exc.exception.detail, "Username or password is incorrect.")

    def test_registration_boundaries_and_duplicate_error(self):
        self.backend.username_exists.return_value = False
        self.backend.create_user.return_value = 7

        with patch.object(AuthService, "hash_password", return_value="hashed"):
            for length in (5, 24):
                username = ("a" * length)
                response = self.service.register(
                    RegisterRequest(
                        username=username,
                        password="valid-password-123",
                        full_name="Alice Bob",
                    )
                )
                self.assertEqual(response.user.id, 7)
                self.assertEqual(response.user.name, username)

        self.backend.username_exists.return_value = True
        with self.assertRaises(AuthError) as exc:
            self.service.register(
                RegisterRequest(
                    username="alice",
                    password="valid-password-123",
                    full_name="Alice Bob",
                )
            )
        self.assertEqual(exc.exception.status_code, 400)
        self.assertEqual(exc.exception.detail, "This username is already taken.")

    def test_reset_password_rejects_old_password_and_updates_new_password(self):
        old_hash = AuthService.hash_password("old-password-123")
        self.backend.get_username_user.return_value = (1, old_hash, "alice")

        with self.assertRaises(AuthError) as same:
            self.service.reset_password(
                ResetPasswordRequest(
                    username="alice",
                    new_password="old-password-123",
                )
            )
        self.assertEqual(same.exception.status_code, 400)

        with patch.object(AuthService, "hash_password", return_value="new-hash"):
            response = self.service.reset_password(
                ResetPasswordRequest(
                    username="alice",
                    new_password="new-password-123",
                )
            )
        self.assertTrue(response.message.startswith("Password reset successfully"))
        self.backend.update_user.assert_called_once_with(
            1, {"password": "new-hash"}
        )

    def test_change_password_boundary_and_error_cases(self):
        old_hash = AuthService.hash_password("old-password-123")
        self.backend.get_user_password.return_value = (1, old_hash)

        with self.assertRaises(AuthError) as wrong:
            self.service.change_password(
                ChangePasswordRequest(
                    user_id=1,
                    current_password="wrong-password",
                    new_password="new-password-123",
                )
            )
        self.assertEqual(wrong.exception.status_code, 401)

        with self.assertRaises(AuthError) as same:
            self.service.change_password(
                ChangePasswordRequest(
                    user_id=1,
                    current_password="old-password-123",
                    new_password="old-password-123",
                )
            )
        self.assertEqual(same.exception.status_code, 400)

    def test_delete_account_blocks_project_membership_and_requires_password(self):
        old_hash = AuthService.hash_password("old-password-123")
        self.backend.get_user_password.return_value = (1, old_hash)
        self.service.database_services.projects.get_projects.return_value = [
            {"id": 10, "name": "Project A"},
            {"id": 11, "name": "Project B"},
        ]

        with self.assertRaises(AuthError) as linked:
            self.service.delete_account(
                "1", DeleteAccountRequest(password="old-password-123")
            )
        self.assertEqual(linked.exception.status_code, 409)
        self.assertEqual(
            linked.exception.detail,
            "Your account could not be deleted because you still belong to these projects: "
            "Project A, Project B. Ask each project manager to remove you, "
            "then come back here and try again.",
        )
        self.service.database_services.auth.delete_account.assert_not_called()

        self.service.database_services.projects.get_projects.return_value = []
        self.service.database_services.auth.delete_account.return_value = True
        result = self.service.delete_account(
            "1", DeleteAccountRequest(password="old-password-123")
        )
        self.assertTrue(result.success)
        self.service.database_services.auth.delete_account.assert_called_once_with(1)


if __name__ == "__main__":
    unittest.main()
