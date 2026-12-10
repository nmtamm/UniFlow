from pydantic import BaseModel, Field
from .assignment_feedback import AssignmentFeedbackResponse
from .project import AutoServiceStatus


class ExtractedTask(BaseModel):
    title: str = Field(..., description="Title of the task")
    description: str = Field(..., description="Description of the task")
    assigned_time: str = Field(..., description="Time assigned to the task")
    due_date: str = Field(..., description="Due date of the task")
    user_id: str = Field(..., description="ID of the user assigned to the task")
    sprint: str = Field(..., description="ID of the sprint associated with the task")
    purpose: str = Field(..., description="Purpose of the task")
    attachments: list[str] = Field(
        ..., description="List of attachment URLs associated with the task"
    )


class GeneratedTaskResponse(BaseModel):
    tasks: list[ExtractedTask] = Field(
        ..., description="List of tasks extracted from the messages"
    )
    no_task_reason: str | None = Field(
        None, description="Reason for no tasks being extracted, if applicable"
    )


class Message(BaseModel):
    sender_id: str = Field(..., description="ID of the sender of the message")
    content: str = Field(..., description="Content of the message")
    timestamp: str = Field(..., description="Timestamp of the message")
    attachments: list[str] = Field(
        ..., description="List of attachment URLs associated with the message"
    )


class TaskResponse(BaseModel):
    id: int | None = Field(..., description="ID of the task")
    title: str = Field(..., description="Title of the task")
    description: str = Field(..., description="Description of the task")
    assigned_time: str | None = Field(..., description="Time assigned to the task")
    due_date: str = Field(..., description="Due date of the task")
    personal: bool | None = Field(
        ..., description="Indicates if the task is personal or not"
    )
    user_id: int = Field(..., description="ID of the user assigned to the task")
    project_id: int = Field(
        ..., description="ID of the project associated with the task"
    )
    sprint_id: int | None = Field(
        ..., description="ID of the sprint associated with the task"
    )
    purpose_id: int | None = Field(
        ..., description="ID of the purpose associated with the task"
    )
    attachments: list[str] = Field(
        ..., description="List of attachment URLs associated with the task"
    )
    status: str | None = Field(..., description="Status of the task")
    parent_task_id: int | None = Field(
        None, description="ID of the parent task if this is a subtask"
    )
    task_id: int | None = Field(
        None, description="Alias of id for backward compatibility"
    )
    review: str | None = Field(
        None, description="Review note when the task is completed"
    )
    is_rework: bool | None = Field(
        None, description="Indicates if the task is a rework task or not"
    )

    def model_post_init(self, __context):
        if self.task_id is None and self.id is not None:
            self.task_id = self.id


class ExtractedTaskResponse(BaseModel):
    id: int = Field(..., description="ID of the extracted task")
    title: str = Field(..., description="Title of the extracted task")
    description: str = Field(..., description="Description of the extracted task")
    # Both nullable, because `Temp_Extracted_Task` stores them that way: extraction often
    # finds a task with nobody named and no date said out loud. Requiring them here made
    # every save of such a candidate a 422 — including a save whose only purpose was to
    # attach a file or to fill one of these two fields in.
    user_id: int | None = Field(
        None, description="ID of the user assigned to the extracted task, if any"
    )
    due_date: str | None = Field(
        None, description="Due date of the extracted task, if any"
    )
    purpose_id: int | None = Field(
        ..., description="ID of the purpose associated with the extracted task"
    )
    sprint_id: int | None = Field(
        ..., description="ID of the sprint associated with the extracted task"
    )
    # Optional with a default so older clients that never sent the field keep working;
    # when it is sent, it replaces the whole resource list for the candidate.
    attachments: list[str] = Field(
        default_factory=list,
        description="Attachment URLs of the extracted task; replaces the stored list",
    )


class EditTaskRequest(BaseModel):
    task: TaskResponse = Field(..., description="The task data to be updated")
    feedback: AssignmentFeedbackResponse | None = Field(
        None, description="Optional feedback data associated with the task"
    )


class ExtractedTaskItem(BaseModel):
    title: str = Field(..., description="Title of the task")
    description: str | None = Field(None, description="Description of the task")
    user_id: int | None = Field(None, description="ID of the user assigned to the task")
    user_name: str | None = Field(
        None, description="Name of the user assigned to the task"
    )
    due_date: str | None = Field(None, description="Due date of the task")
    resources: list[str] = Field(
        default_factory=list,
        description="List of resource URLs associated with the task",
    )


class BatchSaveTasksRequest(BaseModel):
    project_id: int = Field(
        ..., description="ID of the project to which the tasks belong"
    )
    tasks: list[ExtractedTaskItem] = Field(
        ..., description="List of tasks to be saved in batch"
    )


class TaskStatusUpdateRequest(BaseModel):
    expected_status: str = Field(
        ...,
        description="Expected current status of the task for optimistic concurrency check",
    )
    status: str = Field(..., description="Target status to transition the task into")
    review: str | None = Field(
        None, description="Manager review or optional personal-task self-review"
    )


class ExtractionStatusResponse(BaseModel):
    project_id: int = Field(
        ..., description="ID of the project associated with the extraction status"
    )
    status: AutoServiceStatus = Field(
        ..., description="Current status of the extraction process"
    )
    reason: str | None = None
    message: str | None = Field(
        None,
        description="Optional message providing additional context about the status",
    )
