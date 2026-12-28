"""In-flight manual AI requests in this API process, including provider retries."""

from contextlib import contextmanager
from threading import Lock

_lock = Lock()
_active = {}


class AlreadyRunning(Exception):
    pass


@contextmanager
def track_request(user_id: int, project_id: int, kind: str, *, cycle_id=None, target_id=None, mode=None):
    # Review handlers run in a thread pool. Never hold the lock during provider I/O.
    key = (user_id, project_id, kind, cycle_id)
    with _lock:
        if key in _active:
            raise AlreadyRunning
        _active[key] = {
            "projectId": project_id,
            "kind": kind,
            "cycleId": cycle_id,
            "targetId": target_id,
            "mode": mode,
        }
    try:
        yield
    finally:
        with _lock:
            del _active[key]


def active_requests(user_id: int):
    with _lock:
        return [item.copy() for key, item in _active.items() if key[0] == user_id]
