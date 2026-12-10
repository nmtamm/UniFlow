import asyncio
import logging

from datetime import date
from typing import Any, Optional, Protocol

from fastapi import HTTPException, status

# Import all necessary schemas
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from ...schemas.task import TaskResponse

# Import all necessary repositories
from ..database_services import DatabaseServices

# Import all necessary services
from ..external_services import ExternalServices

# Import all necessary error classes
from ...error.organization import OrganizationError

logger = logging.getLogger(__name__)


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
        is_proposed: bool = False,
    ) -> Sprint: ...

    def create_purpose(self, project_id: int, description: str) -> Purpose: ...

    def assign_tasks_to_sprint(
        self, project_id: int, sprint_id: int, task_ids: list[int]
    ) -> None: ...

    def assign_tasks_to_purpose(
        self, project_id: int, purpose_id: int, task_ids: list[int]
    ) -> None: ...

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

    def promote_proposed_sprint(self, project_id: int, sprint_id: int) -> None: ...

    def add_or_update_proposal(
        self, project_id: int, sprint_id: int, task_ids: list[int]
    ) -> None: ...

    def get_proposal_assignments(
        self, sprint_id: Optional[bool], purpose_id: Optional[bool]
    ) -> list[dict[str, Any]]: ...


class OrganizationService:
    """Coordinates project-organization use cases through a backend."""

    def __init__(
        self,
        backend: Optional[OrganizationBackend] = None,
    ):
        self.database_services = DatabaseServices()
        self.backend = (
            backend if backend is not None else self.database_services.organization
        )
        self.external_services = ExternalServices()

    async def require_manager(self, user_id: int, project_id: int) -> None:
        role = await asyncio.to_thread(
            self.database_services.projects.get_role, user_id, project_id
        )
        if role.lower() != "manager":
            raise OrganizationError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User {user_id} is not a manager of project {project_id}.",
            )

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

    async def get_project_sprints(self, project_id: int):
        return await asyncio.to_thread(self.backend.get_project_sprints, project_id)

    async def get_project_purposes(self, project_id: int):
        return await asyncio.to_thread(self.backend.get_project_purposes, project_id)

    async def create_sprint(
        self,
        project_id: int,
        name: str,
        description: Optional[str],
        start_date: str,
        end_date: str,
    ):
        return await asyncio.to_thread(
            self.backend.create_sprint,
            project_id=project_id,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
        )

    async def get_project_sprint_names(self, project_id: int) -> Optional[list[str]]:
        sprints = await asyncio.to_thread(self.backend.get_project_sprints, project_id)
        if sprints is None:
            raise OrganizationError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No sprints found for project {project_id}.",
            )
        return [sprint.name for sprint in sprints]

    async def get_project_purpose_descriptions(
        self, project_id: int
    ) -> Optional[list[str]]:
        purposes = await asyncio.to_thread(
            self.backend.get_project_purposes, project_id
        )
        if purposes is None:
            raise OrganizationError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No purposes found for project {project_id}.",
            )
        return [purpose.description for purpose in purposes]

    async def create_purpose(self, project_id: int, description: str):
        return await asyncio.to_thread(
            self.backend.create_purpose, project_id=project_id, description=description
        )

    async def assign_tasks_to_sprint(
        self, project_id: int, sprint_id: int, task_ids: list[int]
    ):

        # Step 1: Check sprint existence
        sprints = await asyncio.to_thread(self.backend.get_project_sprints, project_id)

        if sprints is None or not any(sprint.id == sprint_id for sprint in sprints):
            raise OrganizationError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Sprint with ID {sprint_id} does not exist in project {project_id}.",
            )

        # Step 2: Assign tasks to sprint
        success = await asyncio.to_thread(
            self.database_services.tasks.assign_tasks_to_sprint,
            project_id,
            sprint_id,
            task_ids,
        )
        if not success:
            raise OrganizationError(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"One or more tasks could not be assigned to sprint {sprint_id}.",
            )

    async def assign_tasks_to_purpose(
        self, project_id: int, purpose_id: int, task_ids: list[int]
    ):
        # Step 1: Check purpose existence
        purposes = await asyncio.to_thread(
            self.backend.get_project_purposes, project_id=project_id
        )

        if purposes is None or not any(
            purpose.id == purpose_id for purpose in purposes
        ):
            raise OrganizationError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Purpose with ID {purpose_id} does not exist in project {project_id}.",
            )

        # Step 2: Assign tasks to purpose
        success = await asyncio.to_thread(
            self.database_services.tasks.assign_tasks_to_purpose,
            project_id,
            purpose_id,
            task_ids,
        )
        if not success:
            raise OrganizationError(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"One or more tasks could not be assigned to purpose {purpose_id}.",
            )

    async def get_unsprinted_tasks(self, project_id: int):
        tasks = await asyncio.to_thread(
            self.database_services.tasks.get_project_tasks, project_id
        )

        # Filter tasks that are not assigned to any sprint
        unsprinted_tasks = [task for task in tasks if task.sprint_id is None]

        logger.info("Unsprinted tasks for project %s: %s", project_id, unsprinted_tasks)
        return unsprinted_tasks

    async def get_unpurposed_tasks(self, project_id: int):
        tasks = await asyncio.to_thread(
            self.database_services.tasks.get_project_tasks, project_id
        )

        # Filter tasks that are not assigned to any purpose
        unpurposed_tasks = [task for task in tasks if task.purpose_id is None]
        return unpurposed_tasks

    async def apply_sprint_proposal_to_db(
        self,
        project_id: int,
        sprints: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
    ):
        return await asyncio.to_thread(
            self.backend.apply_sprint_proposal_to_db,
            project_id=project_id,
            sprints=sprints,
            assignments=assignments,
            task_backend=self.database_services.tasks,
        )

    async def apply_purpose_proposal_to_db(
        self,
        project_id: int,
        purposes: list[dict[str, Any]],
        assignments: list[dict[str, Any]],
        database_services: Optional[DatabaseServices] = None,
    ):
        return await asyncio.to_thread(
            self.backend.apply_purpose_proposal_to_db,
            project_id=project_id,
            purposes=purposes,
            assignments=assignments,
            task_backend=self.database_services.tasks,
        )

    async def create_sprint_proposal(
        self,
        client,
        project_id: int,
        unsprinted_tasks: list[TaskResponse],
        existing_sprints: list[Sprint],
    ):
        # Step 1: Generate proposals
        result = await asyncio.to_thread(
            self.external_services.gemini.sprint_propose,
            client=client,
            unsprinted_tasks=unsprinted_tasks,
            existing_sprints=existing_sprints,
        )

        if result is None:
            return None

        # Step 2: Create new sprints and assign tasks
        for proposal in result.proposals:
            sprint = proposal.sprint

            if sprint.id is None:
                # Create a new proposed sprint
                created_sprint = await self.create_sprint(
                    project_id=project_id,
                    name=sprint.name,
                    description=sprint.description,
                    start_date=sprint.start_date,
                    end_date=sprint.end_date,
                    is_proposed=True,
                )

                # IMPORTANT: create_sprint must return the created Sprint
                sprint_id = created_sprint.id

            else:
                # Reuse an existing sprint
                sprint_id = sprint.id

            # Assign tasks
            if proposal.task_ids:
                await self.backend.add_or_update_proposal(
                    project_id=project_id,
                    sprint_id=sprint_id,
                    task_ids=proposal.task_ids,
                )

        return result

    def promote_sprint_proposal(self, project_id: int, sprints: list[int]):
        # Step 1: Get all proposed sprints for the project
        proposed_sprints = [
            sprint
            for sprint in self.backend.get_project_sprints(project_id)
            if sprint.is_proposed
        ]

        # Step 2: Filter the proposed sprints to only include those in the provided list
        sprints_to_promote = [
            sprint for sprint in proposed_sprints if sprint.id in sprints
        ]

        # Step 3: Apply the promotion to the database
        for sprint in sprints_to_promote:
            sprint_id = sprint.id
            self.backend.promote_proposed_sprint(
                project_id=project_id, sprint_id=sprint_id
            )

    async def get_proposal_assignments(
        self, sprint_id: Optional[bool] = None, purpose_id: Optional[bool] = None
    ):
        return await asyncio.to_thread(
            self.backend.get_proposal_assignments,
            sprint_id=sprint_id,
            purpose_id=purpose_id,
        )
