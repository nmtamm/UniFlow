"""Notification use cases."""

from typing import Optional, Protocol

from ...schemas.notification import Notification
from ..database_services import DatabaseServices

import logging

logger = logging.getLogger(__name__)


class NotificationBackend(Protocol):
    """Persistence operations required by notification use cases."""

    def get_notifications(self, user_id: int) -> list[Notification]: ...

    def mark_all_notifications_read(
        self, user_id: int, project_id: int
    ) -> Optional[bool]: ...

    def mark_notification_read(
        self, user_id: int, project_id: int, notification_id: int
    ) -> bool: ...

    def get_notification_recipient_ids(self, notification_id: int) -> list[int]: ...


class NotificationService:
    """Coordinates notification use cases through a persistence backend."""

    def __init__(self, backend: Optional[NotificationBackend] = None):
        self.database_services = DatabaseServices()
        self.backend = (
            backend if backend is not None else self.database_services.notifications
        )

    def get_notifications(self, user_id: int) -> list[Notification]:
        # Step 1: Get projects associated with the user
        projects = self.database_services.projects.get_projects(user_id)

        # Step 2: Get managers for each project
        managers = {
            project["id"]: self.database_services.projects.get_manager_id(
                user_id, project["id"]
            )
            for project in projects
        }
        for project in projects:
            project["manager_id"] = managers[project["id"]]

        return self.backend.get_notifications(user_id, projects)

    def mark_all_notifications_read(
        self, user_id: int, project_id: int
    ) -> Optional[bool]:
        return self.backend.mark_all_notifications_read(user_id, project_id)

    def mark_notification_read(
        self, user_id: int, project_id: int, notification_id: int
    ) -> bool:
        return self.backend.mark_notification_read(user_id, project_id, notification_id)

    def get_notification_recipient_ids(self, notification_id: int) -> list[int]:
        return self.backend.get_notification_recipient_ids(notification_id)
