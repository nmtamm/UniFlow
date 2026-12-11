import unicodedata
import json
from pathlib import Path
import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.auth_router import router, get_auth_service
from app.services.auth.service import AuthService
from app.utils.auth_token import create_access_token
from app.services.auth.full_name import full_name_error


class FullNameTests(unittest.TestCase):
    def test_shared_unicode_script_cases(self):
        fixture = Path(__file__).resolve().parents[2] / 'frontend' / 'src' / 'test' / 'fixtures' / 'full-name-cases.json'
        cases = json.loads(fixture.read_text(encoding='utf-8'))
        for case in cases:
            with self.subTest(case=case['case']):
                self.assertEqual(full_name_error(case['name']) is None, case['valid'])

    def test_script_latin_modifier_letters_can_register_and_update_profile(self):
        with patch.object(AuthService, 'hash_password', return_value='hashed'):
            for name in ['ʰ' * 8, 'ᵃ' * 8]:
                for operation in ['register', 'profile']:
                    with self.subTest(name=ascii(name), operation=operation):
                        response = self.submit(operation, name)
                        self.assertEqual(response.status_code, 201 if operation == 'register' else 200, response.text)

    def setUp(self):
        self.backend = MagicMock()
        self.backend.username_exists.return_value = False
        self.backend.create_user.return_value = 1
        self.backend.get_profile_user.return_value = MagicMock(id=1, user_name="alice")
        app = FastAPI()
        # These tests isolate validation; rate limiting has its own request tests.
        app.state.registration_limiter = MagicMock(admit=MagicMock(return_value=None))
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_auth_service] = lambda: AuthService(backend=self.backend)
        self.client = TestClient(app)
        self.headers = {"Authorization": f"Bearer {create_access_token(1)}"}

    def submit(self, operation, value):
        if operation == "register":
            return self.client.post('/api/auth/register', json={
                "username": "alice", "password": "long-password123", "full_name": value,
            })
        return self.client.put('/api/auth/profile/1', json={"full_name": value}, headers=self.headers)

    def test_both_operations_reject_invalid_names_before_database_access(self):
        cases = [
            ("", "Full name cannot be empty."),
            ("   ", "Full name cannot be empty."),
            ("A" * 7, "Full name must be at least 8 characters long."),
            ("A" * 51, "Full name must be at most 50 characters long."),
            ("---''---", "Full name must contain at least one Latin letter."),
        ]
        invalid = ['Nguyen123', 'Nguyen@An', 'Nguyen.An', 'Nguyen😀An', 'Nguyen\nAn',
                   '\tNguyen An', 'Nguyen An\n', 'Nguyen\x00An', 'Nguyen\u200bAn',
                   'Nguyen\u00a0An', 'Иван Иванов', '王小明王小明王小明', '\u0301Nguyen An']
        cases += [(name, "Full name can only contain Latin letters, spaces, apostrophes or hyphens.") for name in invalid]
        for operation in ["register", "profile"]:
            for name, message in cases:
                with self.subTest(operation=operation, name=name):
                    response = self.submit(operation, name)
                    self.assertEqual(response.status_code, 400, response.text)
                    self.assertEqual(response.json()['detail'], message)
        self.assertEqual(self.backend.mock_calls, [])

    def test_normalizes_and_stores_valid_names_for_both_operations(self):
        with patch.object(AuthService, 'hash_password', return_value='hashed'):
            for operation in ['register', 'profile']:
                for name in ["O'Connor", 'O’Connor', 'Anne-Marie', 'A' * 8, 'A' * 50,
                             unicodedata.normalize('NFD', '  Nguyễn Chánh Chương  '),
                             unicodedata.normalize('NFD', 'é' * 50)]:
                    with self.subTest(operation=operation, name=name):
                        response = self.submit(operation, name)
                        self.assertEqual(response.status_code, 201 if operation == 'register' else 200, response.text)
                        expected = unicodedata.normalize('NFC', name).strip(' ')
                        self.assertEqual(response.json().get('user', response.json())['fullName'], expected)
                        if operation == 'register':
                            self.backend.create_user.assert_called_with('alice', 'hashed', expected)
                        else:
                            self.backend.update_user.assert_called_with(1, {'fullname': expected})

    def test_missing_and_null_fields_are_rejected(self):
        for payload in [{}, {'full_name': None}]:
            profile = self.client.put('/api/auth/profile/1', json=payload, headers=self.headers)
            register = self.client.post('/api/auth/register', json={
                'username': 'alice', 'password': 'long-password123', **payload,
            })
            self.assertEqual(profile.status_code, 422)
            self.assertEqual(register.status_code, 422)
        self.assertEqual(self.backend.mock_calls, [])

    def test_profile_requires_signed_session_and_ownership(self):
        for token in [None, 'invalid', 'sprint-demo-user-1', create_access_token(1, ttl_seconds=-10)]:
            headers = {'Authorization': f'Bearer {token}'} if token else {}
            response = self.client.put('/api/auth/profile/1', json={'full_name': 'Alice Bob'}, headers=headers)
            self.assertEqual(response.status_code, 401)
        for target in ['2', 'u_2']:
            response = self.client.put(f'/api/auth/profile/{target}', json={'full_name': 'Alice Bob'}, headers=self.headers)
            self.assertEqual(response.status_code, 403)
        self.assertEqual(self.backend.mock_calls, [])
