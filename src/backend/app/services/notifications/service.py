import logging
import asyncio
from typing import Optional, Protocol

# Import all necessary schemas
from ...schemas.notification import Notification

# Import all necesary repositories
from ..database_services import DatabaseServices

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


    async def get_notifications(self, user_id: int) -> list[Notification]:
        # Step 1: Get projects
        projects = await asyncio.to_thread(
            self.database_services.projects.get_projects, user_id
        ) or []

        # Step 2: Get all managers concurrently
        manager_ids = await asyncio.gather(
            *[
                asyncio.to_thread(
                    self.database_services.projects.get_manager_id, user_id, project["id"]
                )
                for project in projects
            ]
        )

        # Step 3: Attach manager IDs
        for project, manager_id in zip(projects, manager_ids):
            project["manager_id"] = manager_id

        # Step 4: Get notifications
        return await asyncio.to_thread(self.backend.get_notifications, user_id, projects)

    async def mark_all_notifications_read(
        self, user_id: int, project_id: int
    ) -> Optional[bool]:
        return await asyncio.to_thread(
            self.backend.mark_all_notifications_read, user_id, project_id
        )

    async def mark_notification_read(
        self, user_id: int, project_id: int, notification_id: int
    ) -> bool:
        return await asyncio.to_thread(
            self.backend.mark_notification_read, user_id, project_id, notification_id
        )

    def get_notification_recipient_ids(self, notification_id: int) -> list[int]:
        return self.backend.get_notification_recipient_ids(notification_id)
