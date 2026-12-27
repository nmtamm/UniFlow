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


def is_divisible(task: TaskResponse, *, sprint: bool) -> bool:
    """Personal tasks never participate in project assignment or AI prompts."""
    return not task.personal and (task.sprint_id if sprint else task.purpose_id) is None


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

    def create_purpose(
        self, project_id: int, description: str, is_proposed: bool = False
    ) -> Purpose: ...

    def get_unpurposed_tasks(self, project_id: int) -> list[dict[str, Any]]: ...

    def add_or_update_proposal(
        self, sprint_id: Optional[int], purpose_id: Optional[int], task_ids: list[int]
    ) -> None: ...

    def get_proposal_assignments(
        self, sprint_id: Optional[bool], purpose_id: Optional[bool]
    ) -> list[dict[str, Any]]: ...

    def delete_proposal(
        self,
        task_id: int,
        sprint: Optional[bool] = None,
        purpose: Optional[bool] = None,
    ) -> None: ...

    def update_sprint_record(self, sprint_id: int, updates: dict) -> None: ...

    def delete_sprint(self, sprint_id: int) -> None: ...

    def update_sprint_proposed_status(
        self, sprint_id: int, is_proposed: bool
    ) -> None: ...

    def update_purpose_record(self, purpose_id: int, updates: dict) -> None: ...

    def delete_purpose(self, purpose_id: int) -> None: ...

    def update_purpose_proposed_status(
        self, purpose_id: int, is_proposed: bool
    ) -> None: ...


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
        if not role or role.lower() != "manager":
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
        is_proposed: bool = False,
    ):
        return await asyncio.to_thread(
            self.backend.create_sprint,
            project_id=project_id,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
            is_proposed=is_proposed,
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

    async def create_purpose(
        self, project_id: int, description: str, is_proposed: bool = False
    ):
        return await asyncio.to_thread(
            self.backend.create_purpose,
            project_id=project_id,
            description=description,
            is_proposed=is_proposed,
        )

    async def get_unsprinted_tasks(self, project_id: int):
        tasks = await asyncio.to_thread(
            self.database_services.tasks.get_project_tasks, project_id
        )

        # Filter tasks that are not assigned to any sprint
        unsprinted_tasks = [task for task in tasks if is_divisible(task, sprint=True)]

        logger.info(
            "Unsprinted tasks for project %s: %d", project_id, len(unsprinted_tasks)
        )
        return unsprinted_tasks

    async def get_unpurposed_tasks(self, project_id: int):
        tasks = await asyncio.to_thread(
            self.database_services.tasks.get_project_tasks, project_id
        )

        # Filter tasks that are not assigned to any purpose
        unpurposed_tasks = [task for task in tasks if is_divisible(task, sprint=False)]
        return unpurposed_tasks

    async def _remaining_ids(self, project_id, candidates, *, sprint: bool):
        # Gemini can take long enough for manual edits or another draft save.
        tasks = (
            await self.get_unsprinted_tasks(project_id)
            if sprint
            else await self.get_unpurposed_tasks(project_id)
        )
        pending = await self.get_proposal_assignments(sprint, not sprint)
        if pending is None:
            raise HTTPException(503, "Could not load pending assignments.")
        return ({task.id for task in candidates} & {task.id for task in tasks}) - {
            row["task_id"] for row in pending
        }

    async def create_sprint_proposal(
        self,
        client,
        project_id: int,
        unsprinted_tasks: list[TaskResponse],
        existing_sprints: list[Sprint],
    ):
        unsprinted_tasks = [
            task for task in unsprinted_tasks if is_divisible(task, sprint=True)
        ]
        if not unsprinted_tasks:
            return None
        result = await asyncio.to_thread(
            self.external_services.gemini.sprint_propose,
            client=client,
            unsprinted_tasks=unsprinted_tasks,
            existing_sprints=existing_sprints,
        )

        if result is None:
            return None

        await self.save_sprint_proposal(project_id, unsprinted_tasks, existing_sprints, result)
        return result

    async def save_sprint_proposal(self, project_id, unsprinted_tasks, existing_sprints, result):
        available = await self._remaining_ids(project_id, unsprinted_tasks, sprint=True)
        valid_ids = {item.id for item in existing_sprints}
        for proposal in result.proposals:
            sprint = proposal.sprint
            task_ids = [i for i in dict.fromkeys(proposal.task_ids) if i in available]
            if not task_ids or (sprint.id is not None and sprint.id not in valid_ids):
                continue
            available.difference_update(task_ids)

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

            await self.add_or_update_proposal(
                sprint_id=sprint_id,
                purpose_id=None,
                task_ids=task_ids,
            )

    async def get_proposal_assignments(
        self, sprint_id: Optional[bool] = None, purpose_id: Optional[bool] = None
    ):
        return await asyncio.to_thread(
            self.backend.get_proposal_assignments,
            sprint_id=sprint_id,
            purpose_id=purpose_id,
        )

    async def add_or_update_proposal(
        self, sprint_id: Optional[int], purpose_id: Optional[int], task_ids: list[int]
    ):
        return await asyncio.to_thread(
            self.backend.add_or_update_proposal,
            sprint_id=sprint_id,
            purpose_id=purpose_id,
            task_ids=task_ids,
        )

    async def delete_proposal(
        self,
        task_id: int,
        sprint: Optional[bool] = None,
        purpose: Optional[bool] = None,
    ):
        return await asyncio.to_thread(
            self.backend.delete_proposal,
            task_id=task_id,
            sprint=sprint,
            purpose=purpose,
        )

    async def update_sprint_record(self, sprint_id: int, updates: dict):
        await asyncio.to_thread(self.backend.update_sprint_record, sprint_id, updates)

    async def clean_up_sprints(self, sprint_ids: list[int]):
        for sprint_id in sprint_ids:
            await asyncio.to_thread(self.backend.delete_sprint, sprint_id=sprint_id)

    async def update_purpose_record(self, purpose_id: int, updates: dict):
        await asyncio.to_thread(self.backend.update_purpose_record, purpose_id, updates)

    async def clean_up_purposes(self, purpose_ids: list[int]):
        for purpose_id in purpose_ids:
            await asyncio.to_thread(self.backend.delete_purpose, purpose_id=purpose_id)

    async def update_sprint_proposed_status(self, sprint_id: int, is_proposed: bool):
        """Update the is_proposed status of a sprint."""
        await asyncio.to_thread(
            self.backend.update_sprint_proposed_status,
            sprint_id,
            is_proposed,
        )

    async def create_purpose_proposal(
        self,
        client,
        project_id: int,
        unpurposed_tasks: list[TaskResponse],
        existing_purposes: list[Purpose],
    ):
        unpurposed_tasks = [
            task for task in unpurposed_tasks if is_divisible(task, sprint=False)
        ]
        if not unpurposed_tasks:
            return None
        result = await asyncio.to_thread(
            self.external_services.gemini.purpose_propose,
            client=client,
            unpurposed_tasks=unpurposed_tasks,
            existing_purposes=existing_purposes,
        )

        if result is None:
            return None

        await self.save_purpose_proposal(project_id, unpurposed_tasks, existing_purposes, result)
        return result

    async def save_purpose_proposal(self, project_id, unpurposed_tasks, existing_purposes, result):
        available = await self._remaining_ids(
            project_id, unpurposed_tasks, sprint=False
        )
        valid_ids = {item.id for item in existing_purposes}
        for proposal in result.proposals:
            purpose = proposal.purpose
            task_ids = [i for i in dict.fromkeys(proposal.task_ids) if i in available]
            if not task_ids or (purpose.id is not None and purpose.id not in valid_ids):
                continue
            available.difference_update(task_ids)

            if purpose.id is None:
                # Create a new proposed purpose
                created_purpose = await self.create_purpose(
                    project_id=project_id,
                    description=purpose.description,
                    is_proposed=True,
                )

                # IMPORTANT: create_purpose must return the created Purpose
                purpose_id = created_purpose.id

            else:
                # Reuse an existing purpose
                purpose_id = purpose.id

            await self.add_or_update_proposal(
                sprint_id=None,
                purpose_id=purpose_id,
                task_ids=task_ids,
            )

    async def update_purpose_proposed_status(self, purpose_id: int, is_proposed: bool):
        """Update the is_proposed status of a purpose."""
        await asyncio.to_thread(
            self.backend.update_purpose_proposed_status,
            purpose_id,
            is_proposed,
        )
