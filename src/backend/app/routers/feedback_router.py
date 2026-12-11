import logging

from fastapi import APIRouter, Depends, HTTPException

# Import the necessary schemas
from ..schemas.assignment_feedback import (
    ReplyAssignmentFeedbackRequest,
    AssignmentFeedbackResponse,
)

# Import all necessary services
from ..services.feedback.service import FeedbackService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Feedback"])


@router.get("/{user_id}/feedbacks", summary="Get assignment feedbacks for a user")
async def get_feedbacks_router(user_id: int):
    try:
        feedbacks = await FeedbackService().get_assignment_feedback()
        return feedbacks
    except Exception as e:
        logger.error(f"Error retrieving feedbacks for user {user_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve feedbacks.")


@router.get(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{assignment_feedback_id}",
    summary="Get assignment feedback by ID for a user in a project and task",
)
async def get_feedback_by_id_router(
    user_id: int,
    project_id: int,
    task_id: int,
    assignment_feedback_id: int,
):
    try:
        feedback = await FeedbackService().get_assignment_feedback_by_id(
            project_id, assignment_feedback_id
        )
        if feedback is None:
            raise HTTPException(status_code=404, detail="Feedback not found.")
        return feedback
    except Exception as e:
        logger.error(
            f"Error retrieving feedback with ID {assignment_feedback_id} for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve feedback.")


@router.get(
    "/{user_id}/projects/{project_id}/feedbacks",
    summary="Get assignment feedbacks for a project",
)
async def get_project_feedbacks_router(
    user_id: int,
    project_id: int,
):
    try:
        feedbacks = await FeedbackService().get_assignment_feedback()

        # Filter feedbacks for the specific project
        feedbacks = [f for f in feedbacks if f.project_id == project_id]
        return feedbacks
    except Exception as e:
        logger.error(
            f"Error retrieving feedbacks for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve feedbacks.")


@router.post(
    "/{user_id}/projects/{project_id}/feedbacks/{feedback_id}/reply",
    summary="Reply to assignment feedback for a task",
)
async def reply_to_feedback_router(
    user_id: int,
    project_id: int,
    feedback_id: int,
    reply: ReplyAssignmentFeedbackRequest,
):
    try:
        success = await FeedbackService().reply_to_assignment_feedback(
            feedback_id, reply.manager_feedback, reply.status
        )
        if not success:
            raise HTTPException(
                status_code=500, detail="Failed to reply to assignment feedback."
            )
        return {"success": True, "message": "Replied to feedback successfully."}

    except Exception as e:
        logger.error(
            f"Error replying to feedback {feedback_id} for user {user_id} and project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to reply to feedback.")


@router.post(
    "/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks",
    summary="Create assignment feedback for a task",
)
async def create_assignment_feedback_router(
    user_id: int,
    project_id: int,
    task_id: int,
    feedback: AssignmentFeedbackResponse,
):
    try:
        success = await FeedbackService().create_assignment_feedback(feedback)
        if not success:
            raise HTTPException(
                status_code=400,
                detail=f"Failed to create assignment feedback for task {task_id}.",
            )
        return {"success": True, "message": "Assignment feedback created successfully."}
    except Exception as e:
        logger.error(
            f"Error creating assignment feedback for user {user_id} in project {project_id}, task {task_id}: {e}"
        )
        raise HTTPException(
            status_code=500, detail="Failed to create assignment feedback."
        )
