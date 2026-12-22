import unicodedata
import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.auth_router import router, get_auth_service
from app.services.auth.password import password_error, normalize_password
from app.services.auth.service import AuthService, AuthError
from app.utils.auth_token import create_access_token


class PasswordPolicyTests(unittest.TestCase):
    def setUp(self):
        self.backend = MagicMock()
        self.backend.username_exists.return_value = False
        self.backend.create_user.return_value = 1
        self.service = AuthService(backend=self.backend)
        app = FastAPI()
        # Exercise password policy independently of request-rate tests.
        app.state.registration_limiter = MagicMock(admit=MagicMock(return_value=None))
        app.include_router(router, prefix='/api')
        app.dependency_overrides[get_auth_service] = lambda: self.service
        self.client = TestClient(app)
        self.headers = {'Authorization': f'Bearer {create_access_token(1)}'}

    def test_policy_boundaries_and_normalization(self):
        cases = [('', 'Password cannot be empty.'),
                 ('a' * 14, 'Password must be at least 15 characters long.'),
                 ('a' * 15, None), ('a' * 72, None),
                 ('a' * 73, 'Password must not exceed 72 UTF-8 bytes.'),
                 ('😀' * 15, None), ('😀' * 18, None),
                 ('😀' * 19, 'Password must not exceed 72 UTF-8 bytes.'),
                 (' ' * 15, None), (unicodedata.normalize('NFD', 'é' * 36), None)]
        for password, error in cases:
            with self.subTest(password=password):
                self.assertEqual(password_error(password), error)
        for control in ['\n', '\r', '\t', '\x00', '\x7f', '\x85', '\u2028', '\u2029', '\ud800']:
            self.assertEqual(password_error('long password here' + control),
                             'Password cannot contain control characters, tabs or line breaks.')
        self.assertEqual(normalize_password('  cafe\u0301 password  '), '  café password  ')

    def test_register_and_reset_enforce_the_same_policy(self):
        for password in ['', 'a' * 14, 'a' * 73, '😀' * 19, 'long password\ntext']:
            for operation in ['register', 'reset-password']:
                payload = {'username': 'alice', 'password': password, 'full_name': 'Alice Bob'} if operation == 'register' else {'username': 'alice', 'new_password': password}
                response = self.client.post(f'/api/auth/{operation}', json=payload)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()['detail'], password_error(password))
        self.assertEqual(self.backend.mock_calls, [])

    def test_change_rejects_invalid_new_passwords(self):
        for password in ['', 'a' * 14, 'a' * 73, 'long password\ntext']:
            response = self.client.post('/api/auth/change-password', headers=self.headers, json={
                'user_id': 1, 'current_password': 'legacy-pass', 'new_password': password,
            })
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json()['detail'], password_error(password))
        self.assertEqual(self.backend.mock_calls, [])

    def test_bcrypt_hashes_nfc_without_trimming(self):
        password = '  café password  '
        hashed = AuthService.hash_password(unicodedata.normalize('NFD', password))
        self.assertTrue(AuthService.verify_password(password, hashed))
        self.assertTrue(AuthService.verify_password(unicodedata.normalize('NFD', password), hashed))
        self.assertFalse(AuthService.verify_password(password.strip(), hashed))

    def test_legacy_short_password_can_still_log_in(self):
        self.backend.get_login_user.return_value = MagicMock(
            id=1, user_name='alice', password=AuthService.hash_password('legacy-pass'), fullname='Alice Bob',
        )
        response = self.client.post('/api/auth/login', json={'username': 'alice', 'password': 'legacy-pass'})
        self.assertEqual(response.status_code, 200)

    def test_register_change_and_reset_store_normalized_passwords(self):
        raw = unicodedata.normalize('NFD', '  café password  ')
        expected = '  café password  '
        self.backend.get_user_password.return_value = (1, 'legacy-pass')
        self.backend.get_username_user.return_value = (1, 'legacy-pass', 'alice')
        with patch.object(AuthService, 'hash_password', return_value='hashed') as hash_password:
            register = self.client.post('/api/auth/register', json={
                'username': 'alice', 'password': raw, 'full_name': 'Alice Bob',
            })
            self.assertEqual(register.status_code, 201)
            hash_password.assert_called_with(expected)
            change = self.client.post('/api/auth/change-password', headers=self.headers, json={
                'user_id': 1, 'current_password': 'legacy-pass', 'new_password': raw,
            })
            self.assertEqual(change.status_code, 200)
            hash_password.assert_called_with(expected)
            reset = self.client.post('/api/auth/reset-password', json={'username': 'alice', 'new_password': raw})
            self.assertEqual(reset.status_code, 200)
            hash_password.assert_called_with(expected)

    def test_missing_bcrypt_is_a_clear_service_error_without_fallback(self):
        with patch('app.services.auth.service.bcrypt', None):
            for operation in [lambda: AuthService.hash_password('long password here'),
                              lambda: AuthService.verify_password('long password here', 'legacy-plain')]:
                with self.assertRaises(AuthError) as ctx:
                    operation()
                self.assertEqual(ctx.exception.status_code, 503)
                self.assertEqual(ctx.exception.detail, 'Password service is unavailable. Please try again later.')
            response = self.client.post('/api/auth/register', json={
                'username': 'alice', 'password': 'long password here', 'full_name': 'Alice Bob',
            })
            self.assertEqual(response.status_code, 503)
            self.backend.create_user.assert_not_called()

    def test_change_requires_signed_session_and_ownership(self):
        payload = {'user_id': 1, 'current_password': 'legacy-pass', 'new_password': 'long password here'}
        for token in [None, 'bad', 'sprint-demo-user-1', create_access_token(1, ttl_seconds=-10)]:
            headers = {'Authorization': f'Bearer {token}'} if token else {}
            self.assertEqual(self.client.post('/api/auth/change-password', headers=headers, json=payload).status_code, 401)
        payload['user_id'] = 2
        self.assertEqual(self.client.post('/api/auth/change-password', headers=self.headers, json=payload).status_code, 403)
        self.assertEqual(self.backend.mock_calls, [])
