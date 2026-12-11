from pydantic import BaseModel, Field


class AssignmentFeedback(BaseModel):
    id: int = Field(..., description="Unique identifier for the assignment feedback.")
    task_id: int = Field(
        ..., description="Identifier of the task associated with the feedback."
    )
    project_id: int = Field(
        ..., description="Identifier of the project associated with the feedback."
    )
    requester_id: int = Field(
        ..., description="Identifier of the user who sent the feedback."
    )
    reason: str = Field(
        ...,
        description="Reason for the feedback (e.g., 'deadline', 'scope', 'assignee', 'other').",
    )
    member_feedback: str | None = Field(
        None, description="Feedback provided by the member."
    )
    manager_response: str | None = Field(
        None, description="Response provided by the manager."
    )
    requested_due_date: str | None = Field(
        None, description="Requested due date for the task (if applicable)."
    )
    status: str = Field(
        ...,
        description="Status of the feedback ('open', 'resent', or 'feedback_rejected').",
    )


class AssignmentFeedbackResponse(BaseModel):
    id: int | None = Field(
        ..., description="Unique identifier for the assignment feedback."
    )
    task_id: int = Field(
        ..., description="Identifier of the task associated with the feedback."
    )
    project_id: int = Field(
        ..., description="Identifier of the project associated with the feedback."
    )
    requester_id: int = Field(
        ..., description="Identifier of the user who sent the feedback."
    )
    reason: str = Field(
        ...,
        description="Reason for the feedback (e.g., 'deadline', 'scope', 'assignee', 'other').",
    )
    member_feedback: str | None = Field(
        None, description="Feedback provided by the member."
    )
    manager_response: str | None = Field(
        None, description="Response provided by the manager."
    )
    requested_due_date: str | None = Field(
        None, description="Requested due date for the task (if applicable)."
    )
    status: str = Field(
        ...,
        description="Status of the feedback ('open', 'resent', or 'feedback_rejected').",
    )


class ReplyAssignmentFeedbackRequest(BaseModel):
    manager_feedback: str = Field(..., description="Response provided by the manager.")
    status: str = Field(
        ...,
        description="Status of the feedback ('open', 'resent', or 'feedback_rejected').",
    )
