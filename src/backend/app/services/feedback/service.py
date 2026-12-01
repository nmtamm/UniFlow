"""Assignment-feedback use cases."""

from .repository import (
    create_assignment_feedback,
    get_assignment_feedback,
    reply_to_assignment_feedback,
    update_assignment_feedback,
)


def get_assignment_feedback_by_id(
    project_id: int, assignment_feedback_id: int
):
    return next(
        (
            feedback
            for feedback in get_assignment_feedback()
            if feedback.id == assignment_feedback_id
            and feedback.project_id == project_id
        ),
        None,
    )
