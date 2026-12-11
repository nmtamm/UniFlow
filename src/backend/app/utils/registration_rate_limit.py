"""Sliding-window registration limit for the single-worker backend.

State is application-local and shared by concurrent requests in this process.
Use a shared limiter (e.g. at the gateway) before running multiple workers/replicas.
"""

from collections import deque
from ipaddress import ip_address
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute


class RegistrationLimiter:
    def __init__(self, clock=monotonic):
        self.clock = clock
        self._requests: dict[str, deque[float]] = {}
        self._lock = Lock()
        self._cleanup_at = 0.0

    def admit(self, client_ip: str) -> int | None:
        """Return Retry-After seconds when the last 60 seconds contain 10 requests."""
        with self._lock:
            now = self.clock()
            cutoff = now - 60
            if now >= self._cleanup_at:
                for key in list(self._requests):
                    queue = self._requests[key]
                    while queue and queue[0] <= cutoff:
                        queue.popleft()
                    if not queue:
                        del self._requests[key]
                self._cleanup_at = now + 60
            queue = self._requests.setdefault(client_ip, deque())
            while queue and queue[0] <= cutoff:
                queue.popleft()
            if len(queue) >= 10:
                return max(1, ceil(queue[0] + 60 - now))
            queue.append(now)
            return None


_initialization_lock = Lock()


class RegistrationRateLimitedRoute(APIRoute):
    def get_route_handler(self):
        original = super().get_route_handler()

        async def limited(request: Request):
            with _initialization_lock:
                if not hasattr(request.app.state, 'registration_limiter'):
                    request.app.state.registration_limiter = RegistrationLimiter()
                limiter = request.app.state.registration_limiter
            # Trust the ASGI peer, not a caller-supplied X-Forwarded-For header.
            peer = request.client.host if request.client else 'unknown'
            try:
                parsed = ip_address(peer)
                peer = str(getattr(parsed, 'ipv4_mapped', None) or parsed)
            except ValueError:
                pass
            retry_after = limiter.admit(peer)
            if retry_after is not None:
                return JSONResponse(
                    status_code=429,
                    content={'detail': 'Too many registration requests. Please try again later.'},
                    headers={'Retry-After': str(retry_after)},
                )
            return await original(request)

        return limited
