import asyncio
import logging
from typing import Any, Protocol
from fastapi import status

# Import all necessary schemas
from ...schemas.project import ProjectMember, Project, AutoServiceStatus
from datetime import datetime, timezone

# Import all necessary repositories
from ..database_services import DatabaseServices

# Import all necessary error classes
from ...error.project import ProjectError

logger = logging.getLogger(__name__)


class ProjectBackend(Protocol):
    """Persistence operations required by ProjectService."""

    def create_project_with_invitations(
        self,
        name: str,
        server_id: str,
        platform: str,
        creator_id: int,
        members: list[ProjectMember],
    ) -> None: ...

    def list_pending_invitations(self, project_id: int, user_id: int) -> list[dict]: ...

    def respond_to_invitation(
        self, notification_id: int, user_id: int, decision: str
    ) -> str: ...

    def get_roles(self) -> list[dict[str, Any]] | None: ...

    def get_project_id(self, server_id: str) -> int | None: ...

    def get_projects(self, user_id: int) -> list[dict[str, Any]] | None: ...

    def get_role(self, user_id: int, project_id: int) -> str | None: ...

    def get_project_members(self, project_id: int) -> list[dict[str, Any]] | None: ...

    def get_pending_project_members(
        self, project_id: int
    ) -> list[dict[str, Any]] | None: ...

    def get_manager_id(self, user_id: int, project_id: int) -> int | None: ...

    def get_project(self, project_id: int) -> Project | None: ...

    def update_latest_reminder_time(self, server_id: str): ...

    def update_private_channel_id(
        self, user_id: int, project_id: int, private_channel_id: str
    ): ...

    def get_private_channels_ids(self, project_id: int) -> list[str] | None: ...

    def get_settings(self, project_id: int, user_id: int) -> dict: ...

    def update_settings(self, project_id: int, user_id: int, updates: dict) -> dict: ...

    def add_managed_project_member(
        self,
        project_id: int,
        user_id: int,
        username: str,
        messaging_account_id: str,
    ) -> dict: ...

    def add_managed_project_members(
        self, project_id: int, user_id: int, members: list[dict]
    ) -> list[dict]: ...

    def remove_managed_project_member(
        self, project_id: int, user_id: int, target_user_id: int
    ) -> None: ...

    def delete_managed_project(self, project_id: int, user_id: int) -> None: ...

    def update_project_summarization_status(
        self, project_id: int, status: AutoServiceStatus
    ) -> None: ...

    def update_project_extraction_status(
        self, project_id: int, status: AutoServiceStatus
    ) -> None: ...

    def update_server_id(self, old_server_id: str, new_server_id: str) -> None: ...

    def get_all_projects(self) -> list[Project] | None: ...


class ProjectService:
    """Coordinates project and membership use cases through a backend."""

    def __init__(self, backend: ProjectBackend | None = None):
        self.database_services = DatabaseServices()
        self.backend: ProjectBackend = (
            backend if backend is not None else self.database_services.projects
        )

    async def add_project(
        self,
        name: str,
        server_id: str,
        platform: str,
        members: list[ProjectMember],
        creator_id: int,
    ):
        platform = platform.lower().capitalize()
        if platform not in ("Discord", "Telegram"):
            raise ProjectError(400, "Platform must be Discord or Telegram.")
        if not name.strip() or not server_id.strip():
            raise ProjectError(400, "Project name and server ID are required.")
        await asyncio.to_thread(
            self.backend.create_project_with_invitations,
            name.strip(),
            server_id,
            platform,
            creator_id,
            members,
        )

        # Cleanup runs after commit. A failed cleanup must not prompt a duplicate creation.
        if platform == "Discord":
            cleanup = self.database_services.messaging.delete_temp_discord_servers
            key = creator_id
        else:
            cleanup = self.database_services.messaging.delete_temp_telegram_groups
            key = server_id
        try:
            await asyncio.to_thread(cleanup, key)
        except Exception:
            logger.exception("Could not clear temporary %s records", platform)

    async def list_pending_invitations(
        self, project_id: int, user_id: int
    ) -> list[dict]:
        return await asyncio.to_thread(
            self.backend.get_pending_project_members, project_id
        )

    async def respond_to_invitation(
        self, user_id: int, project_id: int, decision: str
    ) -> str:
        if decision not in ("accept", "decline"):
            raise ProjectError(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Decision must be 'accept' or 'decline'.",
            )
        elif decision == "accept":
            return await asyncio.to_thread(
                self.backend.accept_invitation, user_id, project_id
            )
        elif decision == "decline":
            return await asyncio.to_thread(
                self.backend.decline_invitation, user_id, project_id
            )

    async def get_roles(self):
        return await asyncio.to_thread(self.backend.get_roles)

    async def get_project_id(self, server_id: str):
        return await asyncio.to_thread(self.backend.get_project_id, server_id)

    async def get_projects(self, user_id: int):
        return await asyncio.to_thread(self.backend.get_projects, user_id)

    async def get_role(self, user_id: int, project_id: int):
        return await asyncio.to_thread(self.backend.get_role, user_id, project_id)

    async def get_project_members(self, project_id: int):
        return await asyncio.to_thread(self.backend.get_project_members, project_id)

    async def get_pending_project_members(self, project_id: int):
        return await asyncio.to_thread(
            self.backend.get_pending_project_members, project_id
        )

    async def get_project_member_ids(self, project_id: int) -> list[int]:
        members = await asyncio.to_thread(self.backend.get_project_members, project_id)
        return [member["user_id"] for member in members]

    async def check_project_existence(self, server_id: str):
        # Get project by server_id
        project = await asyncio.to_thread(self.backend.get_project_id, server_id)

        if project is None:
            return False
        return True

    async def get_manager_id(self, user_id: int, project_id: int):
        return await asyncio.to_thread(self.backend.get_manager_id, user_id, project_id)

    async def require_manager(self, user_id: int, project_id: int) -> None:
        role = await asyncio.to_thread(self.backend.get_role, user_id, project_id)
        if not role or role.strip().lower() != "manager":
            raise ProjectError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only project managers are authorized to organize tasks.",
            )

    async def get_project(self, project_id: int) -> Project | None:
        return await asyncio.to_thread(self.backend.get_project, project_id)

    async def update_latest_reminder_time(self, server_id: str):
        return await asyncio.to_thread(
            self.backend.update_latest_reminder_time, server_id
        )

    async def update_project_summarization_status(
        self, project_id: int, status: AutoServiceStatus
    ):
        return await asyncio.to_thread(
            self.backend.update_project_summarization_status, project_id, status
        )

    async def update_private_channel_id(
        self, project_id: int, user_id: int, private_channel_id: str
    ):
        return await asyncio.to_thread(
            self.backend.update_private_channel_id,
            user_id,
            project_id,
            private_channel_id,
        )

    async def get_private_channels_ids(self, project_id: int) -> list[str] | None:
        return await asyncio.to_thread(
            self.backend.get_private_channels_ids, project_id
        )

    async def llm_call_enabled(self, project_id: int) -> bool:
        project = await asyncio.to_thread(self.backend.get_project, project_id)
        if not project:
            raise ProjectError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Project with ID {project_id} not found.",
            )
        # Block if either LLM operation is currently running
        if (
            project.extraction_status == AutoServiceStatus.PROCESSING
            or project.summarization_status == AutoServiceStatus.PROCESSING
        ):
            logger.info(
                "LLM operation already processing for project %s.",
                project.id,
            )
            return False

        latest_times = [
            project.latest_extraction_time,
            project.latest_summarization_time,
        ]

        latest_times = [t for t in latest_times if t is not None]

        if not latest_times:
            return True

        normalized_times = []

        for timestamp in latest_times:

            if isinstance(timestamp, str):
                timestamp = datetime.fromisoformat(timestamp)

            if timestamp.tzinfo is None:
                timestamp = timestamp.replace(tzinfo=timezone.utc)

            normalized_times.append(timestamp)

        latest_time = max(normalized_times)

        elapsed = (datetime.now(timezone.utc) - latest_time).total_seconds()

        return elapsed >= project.llm_cooldown_minutes * 60

    async def update_project_extraction_status(
        self, project_id: int, status: AutoServiceStatus
    ):
        return await asyncio.to_thread(
            self.backend.update_project_extraction_status, project_id, status
        )

    async def get_settings(self, project_id: int, user_id: int) -> dict:
        return await asyncio.to_thread(self.backend.get_settings, project_id, user_id)

    async def update_settings(
        self, project_id: int, user_id: int, updates: dict
    ) -> dict:
        return await asyncio.to_thread(
            self.backend.update_settings, project_id, user_id, updates
        )

    async def add_managed_project_member(
        self,
        project_id: int,
        user_id: int,
        username: str,
        messaging_account_id: str,
    ) -> dict:
        return await asyncio.to_thread(
            self.backend.add_managed_project_member,
            project_id,
            user_id,
            username,
            messaging_account_id,
        )

    async def add_managed_project_members(
        self, project_id: int, user_id: int, members: list[dict]
    ) -> list[dict]:
        return await asyncio.to_thread(
            self.backend.add_managed_project_members, project_id, user_id, members
        )

    async def remove_managed_project_member(
        self, project_id: int, user_id: int, target_user_id: int
    ) -> None:
        return await asyncio.to_thread(
            self.backend.remove_managed_project_member,
            project_id,
            user_id,
            target_user_id,
        )

    async def delete_managed_project(self, project_id: int, user_id: int) -> None:
        return await asyncio.to_thread(
            self.backend.delete_managed_project, project_id, user_id
        )

    async def update_server_id(self, old_server_id: str, new_server_id: str) -> None:
        return await asyncio.to_thread(
            self.backend.update_server_id, old_server_id, new_server_id
        )

    async def get_all_projects(self) -> list[Project] | None:
        return await asyncio.to_thread(self.backend.get_all_projects)
