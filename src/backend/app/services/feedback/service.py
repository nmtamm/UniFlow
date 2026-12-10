import asyncio
import logging

from typing import Any, Optional, Protocol

# Import necessary schemas
from ...schemas.assignment_feedback import AssignmentFeedbackResponse

# Import all necessary repositories
from ..database_services import DatabaseServices


class FeedbackBackend(Protocol):
    """Persistence operations required by feedback use cases."""

    def get_assignment_feedback(self) -> Any: ...

    def create_assignment_feedback(
        self, feedback: AssignmentFeedbackResponse
    ) -> Optional[bool]: ...

    def update_assignment_feedback(
        self, feedback: AssignmentFeedbackResponse
    ) -> Optional[bool]: ...

    def reply_to_assignment_feedback(
        self, assignment_feedback_id: int, manager_response: str, status: str
    ) -> Optional[bool]: ...


class FeedbackService:
    """Coordinates assignment-feedback use cases through a persistence backend."""

    def __init__(self, backend: Optional[FeedbackBackend] = None):
        self.database_services = DatabaseServices()
        self.backend = (
            backend if backend is not None else self.database_services.feedback
        )

    async def get_assignment_feedback(self):
        return await asyncio.to_thread(self.backend.get_assignment_feedback)

    async def get_assignment_feedback_by_id(
        self, project_id: int, assignment_feedback_id: int
    ):
        feedback_list = await asyncio.to_thread(self.backend.get_assignment_feedback)

        return next(
            (
                feedback
                for feedback in feedback_list
                if feedback.id == assignment_feedback_id
                and feedback.project_id == project_id
            ),
            None,
        )

    async def create_assignment_feedback(
        self, feedback: AssignmentFeedbackResponse
    ) -> Optional[bool]:
        return await asyncio.to_thread(
            self.backend.create_assignment_feedback, feedback
        )

    async def update_assignment_feedback(
        self, feedback: AssignmentFeedbackResponse
    ) -> Optional[bool]:
        return await asyncio.to_thread(
            self.backend.update_assignment_feedback, feedback
        )

    async def reply_to_assignment_feedback(
        self, assignment_feedback_id: int, manager_response: str, status: str
    ) -> Optional[bool]:
        return await asyncio.to_thread(
            self.backend.reply_to_assignment_feedback,
            assignment_feedback_id,
            manager_response,
            status,
        )
