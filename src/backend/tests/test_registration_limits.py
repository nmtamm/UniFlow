from concurrent.futures import ThreadPoolExecutor
import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.auth_router import router, get_auth_service
from app.schemas.auth import MemberResponse, RegisterResponse, RegisterRequest
from app.services.auth.service import AuthService, AuthError
from app.services.auth.repository import AuthRepository
from app.utils.registration_rate_limit import RegistrationLimiter


class RegistrationLimitTests(unittest.TestCase):
    def setUp(self):
        self.now = 0.0
        self.app = FastAPI()
        self.app.include_router(router, prefix='/api')
        self.app.state.registration_limiter = RegistrationLimiter(clock=lambda: self.now)
        self.service = MagicMock(spec=AuthService)
        self.service.register.return_value = RegisterResponse(user=MemberResponse(
            id=1, name='Alice', fullName='Alice Bob', initials='AB', avatarColor='#4361EE',
        ), token='token')
        self.app.dependency_overrides[get_auth_service] = lambda: self.service
        self.client = TestClient(self.app, client=('192.0.2.1', 5000))
        self.payload = {'username': 'Alice', 'password': 'long password here', 'full_name': 'Alice Bob'}

    def register(self, **kwargs):
        return self.client.post('/api/auth/register', json=self.payload, **kwargs)

    def test_eleventh_request_is_rejected_before_service_and_recovers_after_window(self):
        for _ in range(10):
            self.assertEqual(self.register().status_code, 201)
        response = self.register()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers['Retry-After'], '60')
        self.assertEqual(self.service.register.call_count, 10)
        self.now = 59.2
        self.assertEqual(self.register().headers['Retry-After'], '1')
        self.now = 60.0
        self.assertEqual(self.register().status_code, 201)

    def test_limits_are_independent_by_ip_and_forwarded_header_cannot_bypass(self):
        for i in range(10):
            self.assertEqual(self.register(headers={'X-Forwarded-For': f'203.0.113.{i}'}).status_code, 201)
        self.assertEqual(self.register(headers={'X-Forwarded-For': '203.0.113.250'}).status_code, 429)
        other = TestClient(self.app, client=('192.0.2.2', 5000))
        self.assertEqual(other.post('/api/auth/register', json=self.payload).status_code, 201)

    def test_invalid_json_and_invalid_fields_also_count(self):
        for _ in range(5):
            self.assertEqual(self.client.post('/api/auth/register', content='{', headers={'Content-Type': 'application/json'}).status_code, 422)
            self.assertEqual(self.client.post('/api/auth/register', json={}).status_code, 422)
        self.assertEqual(self.register().status_code, 429)
        self.service.register.assert_not_called()

    def test_other_auth_requests_do_not_consume_registration_limit(self):
        for _ in range(15):
            self.assertEqual(self.client.post('/api/auth/login', json={}).status_code, 422)
        self.assertEqual(self.register().status_code, 201)

    def test_concurrent_requests_admit_at_most_ten(self):
        limiter = self.app.state.registration_limiter
        with ThreadPoolExecutor(max_workers=20) as pool:
            results = list(pool.map(lambda _: limiter.admit('192.0.2.1'), range(100)))
        self.assertEqual(results.count(None), 10)
        self.assertEqual(results.count(60), 90)

    def test_window_is_sliding_and_stale_ip_entries_are_cleaned_up(self):
        limiter = self.app.state.registration_limiter
        for index in range(10):
            self.now = float(index)
            self.assertIsNone(limiter.admit('192.0.2.1'))
        self.now = 60.0
        self.assertIsNone(limiter.admit('192.0.2.1'))
        self.assertEqual(limiter.admit('192.0.2.1'), 1)
        self.now = 121.0
        limiter.admit('192.0.2.2')
        self.assertNotIn('192.0.2.1', limiter._requests)


class UsernameCaseTests(unittest.TestCase):
    def test_duplicate_query_is_explicitly_case_sensitive(self):
        conn = MagicMock()
        conn.cursor.return_value.fetchone.return_value = None
        repository = AuthRepository(connection_factory=lambda: conn)
        self.assertFalse(repository.username_exists('Alice'))
        sql, username = conn.cursor.return_value.execute.call_args.args
        self.assertIn('COLLATE SQL_Latin1_General_CP1_CS_AS', sql)
        self.assertEqual(username, 'Alice')

    def test_case_variants_can_register_but_exact_duplicate_is_rejected(self):
        backend = MagicMock()
        names = set()
        backend.username_exists.side_effect = lambda name: name in names
        def create_user(username, _password, _full_name):
            names.add(username)
            return len(names)
        backend.create_user.side_effect = create_user
        service = AuthService(backend=backend)
        with patch.object(AuthService, 'hash_password', return_value='hashed'):
            for username in ['Alice', 'alice']:
                result = service.register(RegisterRequest(username=username, password='long password here', full_name='Alice Bob'))
                self.assertEqual(result.user.name, username)
            with self.assertRaises(AuthError) as ctx:
                service.register(RegisterRequest(username='Alice', password='long password here', full_name='Alice Bob'))
            self.assertEqual(ctx.exception.detail, 'This username is already taken.')
        self.assertEqual(names, {'Alice', 'alice'})
