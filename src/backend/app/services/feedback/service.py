"""Assignment-feedback use cases."""

from typing import Any, Optional, Protocol

from ...schemas.assignment_feedback import AssignmentFeedbackResponse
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

    def get_assignment_feedback(self):
        return self.backend.get_assignment_feedback()

    def get_assignment_feedback_by_id(
        self, project_id: int, assignment_feedback_id: int
    ):
        return next(
            (
                feedback
                for feedback in self.backend.get_assignment_feedback()
                if feedback.id == assignment_feedback_id
                and feedback.project_id == project_id
            ),
            None,
        )

    def create_assignment_feedback(
        self, feedback: AssignmentFeedbackResponse
    ) -> Optional[bool]:
        return self.backend.create_assignment_feedback(feedback)

    def update_assignment_feedback(
        self, feedback: AssignmentFeedbackResponse
    ) -> Optional[bool]:
        return self.backend.update_assignment_feedback(feedback)

    def reply_to_assignment_feedback(
        self, assignment_feedback_id: int, manager_response: str, status: str
    ) -> Optional[bool]:
        return self.backend.reply_to_assignment_feedback(
            assignment_feedback_id, manager_response, status
        )
