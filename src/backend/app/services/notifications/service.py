"""Notification use cases."""

from typing import Optional, Protocol

from ...schemas.notification import Notification
from .repository import NotificationRepository


class NotificationBackend(Protocol):
    """Persistence operations required by notification use cases."""

    def get_notifications(self, user_id: int) -> list[Notification]: ...

    def mark_all_notifications_read(
        self, user_id: int, project_id: int
    ) -> Optional[bool]: ...


class NotificationService:
    """Coordinates notification use cases through a persistence backend."""

    def __init__(self, backend: Optional[NotificationBackend] = None):
        self.backend = backend if backend is not None else NotificationRepository()

    def get_notifications(self, user_id: int) -> list[Notification]:
        return self.backend.get_notifications(user_id)

    def mark_all_notifications_read(
        self, user_id: int, project_id: int
    ) -> Optional[bool]:
        return self.backend.mark_all_notifications_read(user_id, project_id)
