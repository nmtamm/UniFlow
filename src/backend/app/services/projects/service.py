"""Project use cases and membership-level rules."""

from typing import Any, Protocol

from fastapi import status

from ...schemas.project import ProjectMember, Project, AutoServiceStatus
from ..database_services import DatabaseServices
import logging
from datetime import datetime, timezone

logger = logging.getLogger(__name__)


class ProjectError(Exception):
    """Project failure with a safe client-facing status and message"""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ProjectBackend(Protocol):
    """Persistence operations required by ProjectService."""

    def add_project(
        self, name: str, server_id: str, platform: str, members: list[ProjectMember]
    ) -> bool | None: ...

    def get_roles(self) -> list[dict[str, Any]] | None: ...

    def get_project_id(self, server_id: str) -> int | None: ...

    def get_server_platform(self, project_id: int) -> str | None: ...

    def get_project_sprint_names(self, project_id: int) -> list[str] | None: ...

    def get_project_purpose_descriptions(self, project_id: int) -> list[str] | None: ...

    def get_server_id(self, project_id: int) -> str | None: ...

    def add_project_member(self, project_id: int, user_id: int) -> bool: ...

    def get_projects(self, user_id: int) -> list[dict[str, Any]] | None: ...

    def get_role(self, user_id: int, project_id: int) -> str | None: ...

    def get_project_members(self, project_id: int) -> list[dict[str, Any]] | None: ...

    def check_project_existence(self, server_id: str) -> bool | None: ...

    def get_manager_id(self, user_id: int, project_id: int) -> int | None: ...

    def get_project(self, project_id: int) -> Project | None: ...

    def get_all_projects(self) -> list[Project] | None: ...

    def update_latest_reminder_time(self, server_id: str): ...

    def update_private_channel_id(
        self, user_id: int, project_id: int, private_channel_id: str
    ): ...

    def get_private_channels_ids(self, project_id: int) -> list[str] | None: ...

    def get_settings(self, project_id: int, user_id: int) -> dict: ...

    def update_settings(self, project_id: int, user_id: int, updates: dict) -> dict: ...

    def get_managed_project_members(
        self, project_id: int, user_id: int
    ) -> list[dict]: ...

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


class ProjectService:
    """Coordinates project and membership use cases through a backend."""

    def __init__(self, backend: ProjectBackend | None = None):
        self.database_services = DatabaseServices()
        self.backend: ProjectBackend = (
            backend if backend is not None else self.database_services.projects
        )

    def add_project(
        self, name: str, server_id: str, platform: str, members: list[ProjectMember]
    ):
        # Step 1: Prepare user data for Project_Member table
        refined_members = []
        for member in members:
            user = self.database_services.auth.get_user_by_username(member.user_name)
            if not user:
                raise ProjectError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"User '{member.user_name}' does not exist.",
                )
            refined_members.append(
                {
                    "user_id": user[0],
                    "messaging_account_id": member.messaging_account_id,
                    "role": member.role,
                }
            )

        # Step 2: Get project's platform
        if platform.lower() not in ["discord", "telegram"]:
            raise ProjectError(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid platform '{platform}'. Must be 'Discord' or 'Telegram'.",
            )
        platform = platform.lower().capitalize()

        # Step 3: Add project to Project table
        project_id = self.backend.add_project(name, server_id, platform)
        if project_id is None:
            raise ProjectError(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to add project '{name}' with server ID '{server_id}'.",
            )

        # Step 5: Add members to Project_Member table
        for member in refined_members:
            member_add_success = self.backend.add_project_member(
                project_id,
                member["user_id"],
                member["messaging_account_id"],
                member["role"],
            )
            if not member_add_success:
                raise ProjectError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Failed to add user ID '{member['user_id']}' to project '{project_id}'.",
                )

        # Step 6: Delete temporary platform records.
        if platform == "Discord":
            # Get manager id for the newly created projec
            manager_id = self.backend.get_manager_id(
                refined_members[0]["user_id"], project_id
            )

            temp_server_delete_success = (
                self.database_services.messaging.delete_temp_discord_servers(manager_id)
            )

            if not temp_server_delete_success:
                raise ProjectError(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to delete temporary Discord server records for manager ID '{manager_id}'.",
                )
        elif platform == "Telegram":
            temp_group_delete_success = (
                self.database_services.messaging.delete_temp_telegram_groups(server_id)
            )

            if not temp_group_delete_success:
                raise ProjectError(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to delete temporary Telegram group records for server ID '{server_id}'.",
                )

    def get_roles(self):
        return self.backend.get_roles()

    def get_project_id(self, server_id: str):
        return self.backend.get_project_id(server_id)

    def get_server_platform(self, project_id: int):
        return self.backend.get_server_platform(project_id)

    def get_project_sprint_names(self, project_id: int):
        return self.backend.get_project_sprint_names(project_id)

    def get_project_purpose_descriptions(self, project_id: int):
        return self.backend.get_project_purpose_descriptions(project_id)

    def get_server_id(self, project_id: int):
        return self.backend.get_server_id(project_id)

    def get_projects(self, user_id: int):
        return self.backend.get_projects(user_id)

    def get_role(self, user_id: int, project_id: int):
        return self.backend.get_role(user_id, project_id)

    def get_project_members(self, project_id: int):
        return self.backend.get_project_members(project_id)

    def get_project_member_ids(self, project_id: int) -> list[int]:
        return [
            member["user_id"] for member in self.backend.get_project_members(project_id)
        ]

    def check_project_existence(self, server_id: str):
        return self.backend.check_project_existence(server_id)

    def get_manager_id(self, user_id: int, project_id: int):
        return self.backend.get_manager_id(user_id, project_id)

    def require_manager(self, user_id: int, project_id: int) -> None:
        role = self.backend.get_role(user_id, project_id)
        if not role or role.strip().lower() != "manager":
            raise ProjectError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only project managers are authorized to organize tasks.",
            )

    def get_project(self, project_id: int) -> Project | None:
        return self.backend.get_project(project_id)

    def get_all_projects(self) -> list[Project] | None:
        return self.backend.get_all_projects()

    def update_latest_reminder_time(self, server_id: str):
        self.backend.update_latest_reminder_time(server_id)

    def update_project_summarization_status(
        self, project_id: int, status: AutoServiceStatus
    ):
        self.backend.update_project_summarization_status(project_id, status)

    def update_private_channel_id(
        self, project_id: int, user_id: int, private_channel_id: str
    ):
        self.backend.update_private_channel_id(user_id, project_id, private_channel_id)

    def get_private_channels_ids(self, project_id: int) -> list[str] | None:
        return self.backend.get_private_channels_ids(project_id)

    def llm_call_enabled(self, project_id: int) -> bool:
        project = self.backend.get_project(project_id)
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

    def update_project_extraction_status(
        self, project_id: int, status: AutoServiceStatus
    ):
        self.backend.update_project_extraction_status(project_id, status)

    def get_settings(self, project_id: int, user_id: int) -> dict:
        return self.backend.get_settings(project_id, user_id)

    def update_settings(self, project_id: int, user_id: int, updates: dict) -> dict:
        return self.backend.update_settings(project_id, user_id, updates)

    def get_managed_project_members(self, project_id: int, user_id: int) -> list[dict]:
        return self.backend.get_managed_project_members(project_id, user_id)

    def add_managed_project_member(
        self,
        project_id: int,
        user_id: int,
        username: str,
        messaging_account_id: str,
    ) -> dict:
        return self.backend.add_managed_project_member(
            project_id, user_id, username, messaging_account_id
        )

    def add_managed_project_members(
        self, project_id: int, user_id: int, members: list[dict]
    ) -> list[dict]:
        return self.backend.add_managed_project_members(project_id, user_id, members)

    def remove_managed_project_member(
        self, project_id: int, user_id: int, target_user_id: int
    ) -> None:
        self.backend.remove_managed_project_member(project_id, user_id, target_user_id)

    def delete_managed_project(self, project_id: int, user_id: int) -> None:
        self.backend.delete_managed_project(project_id, user_id)

    def update_server_id(self, old_server_id: str, new_server_id: str) -> None:
        self.backend.update_server_id(old_server_id, new_server_id)
