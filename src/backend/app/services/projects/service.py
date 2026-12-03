"""Project use cases and membership-level rules."""

from typing import Any, Protocol

from fastapi import HTTPException, status

from ...schemas.project import ProjectMember
from .repository import ProjectRepository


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

    def get_projects(self, user_id: int) -> list[dict[str, Any]] | None: ...

    def get_role(self, user_id: int, project_id: int) -> str | None: ...

    def get_project_members(self, project_id: int) -> list[dict[str, Any]] | None: ...

    def check_project_existence(self, server_id: str) -> bool | None: ...

    def get_manager_id(self, user_id: int, project_id: int) -> int | None: ...


class ProjectService:
    """Coordinates project and membership use cases through a backend."""

    def __init__(self, backend: ProjectBackend | None = None):
        self.backend: ProjectBackend = (
            backend if backend is not None else ProjectRepository()
        )

    def add_project(self, name: str, server_id: str, platform: str, members):
        return self.backend.add_project(name, server_id, platform, members)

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
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only project managers are authorized to organize tasks.",
            )
