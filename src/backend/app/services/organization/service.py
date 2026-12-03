"""Project organization use cases and validation."""

from datetime import date
from typing import Any, Optional, Protocol

from fastapi import HTTPException, status

from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from ..projects.service import ProjectService
from .repository import OrganizationRepository


class OrganizationBackend(Protocol):
    """Persistence operations required by project-organization use cases."""

    def get_project_sprints(self, project_id: int) -> Optional[list[Sprint]]: ...

    def get_project_purposes(self, project_id: int) -> Optional[list[Purpose]]: ...

    def create_sprint(
        self,
        project_id: int,
        name: str,
        description: Optional[str],
        start_date: str,
        end_date: str,
    ) -> Sprint: ...

    def create_purpose(self, project_id: int, description: str) -> Purpose: ...

    def assign_tasks_to_sprint(
        self, project_id: int, sprint_id: int, task_ids: list[int]
    ) -> None: ...

    def assign_tasks_to_purpose(
        self, project_id: int, purpose_id: int, task_ids: list[int]
    ) -> None: ...

    def get_unsprinted_tasks(self, project_id: int) -> list[dict[str, Any]]: ...

    def get_unpurposed_tasks(self, project_id: int) -> list[dict[str, Any]]: ...

    def apply_sprint_proposal_to_db(
        self,
        project_id: int,
        sprints: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ) -> None: ...

    def apply_purpose_proposal_to_db(
        self,
        project_id: int,
        purposes: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ) -> None: ...


class OrganizationService:
    """Coordinates project-organization use cases through a backend."""

    def __init__(
        self,
        backend: Optional[OrganizationBackend] = None,
    ):
        self.backend = backend if backend is not None else OrganizationRepository()
       

    def require_manager(self, user_id: int, project_id: int) -> None:
        ProjectService().require_manager(user_id, project_id)

    @staticmethod
    def validate_sprint_dates(start_date: str, end_date: str) -> None:
        try:
            start = date.fromisoformat(start_date[:10])
            end = date.fromisoformat(end_date[:10])
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Sprint dates must be valid YYYY-MM-DD values.",
            ) from exc
        if end < start:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="End date must be on or after start date.",
            )

    def get_project_sprints(self, project_id: int):
        return self.backend.get_project_sprints(project_id)

    def get_project_purposes(self, project_id: int):
        return self.backend.get_project_purposes(project_id)

    def create_sprint(
        self,
        project_id: int,
        name: str,
        description: Optional[str],
        start_date: str,
        end_date: str,
    ):
        return self.backend.create_sprint(
            project_id=project_id,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
        )

    def create_purpose(self, project_id: int, description: str):
        return self.backend.create_purpose(
            project_id=project_id, description=description
        )

    def assign_tasks_to_sprint(
        self, project_id: int, sprint_id: int, task_ids: list[int]
    ):
        return self.backend.assign_tasks_to_sprint(
            project_id=project_id, sprint_id=sprint_id, task_ids=task_ids
        )

    def assign_tasks_to_purpose(
        self, project_id: int, purpose_id: int, task_ids: list[int]
    ):
        return self.backend.assign_tasks_to_purpose(
            project_id=project_id, purpose_id=purpose_id, task_ids=task_ids
        )

    def get_unsprinted_tasks(self, project_id: int):
        return self.backend.get_unsprinted_tasks(project_id)

    def get_unpurposed_tasks(self, project_id: int):
        return self.backend.get_unpurposed_tasks(project_id)

    def apply_sprint_proposal_to_db(
        self,
        project_id: int,
        sprints: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ):
        return self.backend.apply_sprint_proposal_to_db(
            project_id=project_id, sprints=sprints, assignments=assignments
        )

    def apply_purpose_proposal_to_db(
        self,
        project_id: int,
        purposes: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ):
        return self.backend.apply_purpose_proposal_to_db(
            project_id=project_id, purposes=purposes, assignments=assignments
        )
