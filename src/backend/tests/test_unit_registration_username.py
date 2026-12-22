import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.auth_router import get_auth_service, router
from app.services.auth.service import AuthService


class RegistrationUsernameTests(unittest.TestCase):
    def setUp(self):
        self.backend = MagicMock()
        self.backend.username_exists.return_value = False
        self.backend.create_user.return_value = 1
        self.service = AuthService(backend=self.backend)
        app = FastAPI()
        app.state.registration_limiter = MagicMock(admit=MagicMock(return_value=None))
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_auth_service] = lambda: self.service
        self.client = TestClient(app)

    def register(self, **overrides):
        payload = {"username": "Alice_09-test", "password": "long-password123", "full_name": "Alice Bob"}
        payload.update(overrides)
        return self.client.post("/api/auth/register", json=payload)

    def test_rejects_invalid_usernames_before_accessing_database(self):
        cases = [
            ("", "Username cannot be empty."),
            ("   ", "Username cannot be empty."),
            ("abcd", "Username must be at least 5 characters long."),
            ("x" * 25, "Username must be at most 24 characters long."),
        ]
        character_error = "Username can only contain Latin letters, digits, underscores or dashes."
        cases.extend((name, character_error) for name in [
            "alice bob", "alice.bob", "alice@bob", "Nguyễn", "caféa", "用户名字名", "abc\nxyz",
        ])
        for name, message in cases:
            with self.subTest(name=name):
                response = self.register(username=name)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()["detail"], message)
        self.backend.username_exists.assert_not_called()
        self.backend.create_user.assert_not_called()

    def test_missing_or_null_username_is_rejected_by_schema(self):
        for payload in [
            {"password": "long-password123", "full_name": "Alice Bob"},
            {"username": None, "password": "long-password123", "full_name": "Alice Bob"},
            {"name": "Alice_09-test", "password": "long-password123", "full_name": "Alice Bob"},
        ]:
            response = self.client.post("/api/auth/register", json=payload)
            self.assertEqual(response.status_code, 422)
        self.backend.create_user.assert_not_called()

    def test_accepts_boundaries_and_trims_username(self):
        with patch.object(AuthService, "hash_password", return_value="hashed"), patch(
            "app.services.auth.service.create_access_token", return_value="token"
        ):
            for name in ["  abcde  ", "x" * 24, "Alice_09-test", "12345", "_____", "-----"]:
                with self.subTest(name=name):
                    response = self.register(username=name)
                    self.assertEqual(response.status_code, 201, response.text)
                    self.assertEqual(response.json()["user"]["name"], name.strip())
                    self.backend.create_user.assert_called_with(name.strip(), "hashed", "Alice Bob")

    def test_duplicate_username_is_still_rejected(self):
        self.backend.username_exists.return_value = True
        response = self.register()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "This username is already taken.")
        self.backend.create_user.assert_not_called()
