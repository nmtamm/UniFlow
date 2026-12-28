from pydantic import (
    BaseModel,
    Field,
    field_validator,
    model_validator,
    StrictStr,
    ConfigDict,
    TypeAdapter,
    AnyHttpUrl,
    AwareDatetime,
)
from typing import Annotated, Literal, Optional
from datetime import datetime, timezone

# Import necessary schemas
from .assignment_feedback import AssignmentFeedbackResponse
from .project import AutoServiceStatus


class ExtractedTask(BaseModel):
    title: str = Field(..., description="Title of the task")
    description: str = Field(..., description="Description of the task")
    assigned_time: str = Field(..., description="Time assigned to the task")
    due_date: str | None = Field(None, description="Due date of the task")
    user_id: str | None = Field(None, description="ID of the user assigned to the task")
    sprint: str | None = Field(None, description="ID of the sprint associated with the task")
    purpose: str | None = Field(None, description="Purpose of the task")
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


# class TaskResponse(BaseModel):
#     id: int | None = Field(..., description="ID of the task")
#     title: str = Field(..., description="Title of the task")
#     description: str = Field(..., description="Description of the task")
#     assigned_time: str | None = Field(..., description="Time assigned to the task")
#     due_date: str = Field(..., description="Due date of the task")
#     personal: bool | None = Field(
#         ..., description="Indicates if the task is personal or not"
#     )
#     user_id: int = Field(..., description="ID of the user assigned to the task")
#     project_id: int = Field(
#         ..., description="ID of the project associated with the task"
#     )
#     sprint_id: int | None = Field(
#         ..., description="ID of the sprint associated with the task"
#     )
#     purpose_id: int | None = Field(
#         ..., description="ID of the purpose associated with the task"
#     )
#     resources: list[str] = Field(
#         ..., description="List of attachment URLs associated with the task"
#     )
#     status: str | None = Field(..., description="Status of the task")
#     parent_task_id: int | None = Field(
#         None, description="ID of the parent task if this is a subtask"
#     )
#     task_id: int | None = Field(
#         None, description="Alias of id for backward compatibility"
#     )
#     review: str | None = Field(
#         None, description="Review note when the task is completed"
#     )
#     is_rework: bool | None = Field(
#         None, description="Indicates if the task is a rework task or not"
#     )

#     def model_post_init(self, __context):
#         if self.task_id is None and self.id is not None:
#             self.task_id = self.id


class ExtractedTaskResponse(BaseModel):
    # The edit request shares this model and already identifies the project in its URL.
    project_id: int | None = None
    id: int = Field(..., description="ID of the extracted task")
    title: str = Field(..., description="Title of the extracted task")
    description: str = Field(..., description="Description of the extracted task")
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


class ResourceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    link: StrictStr

    @field_validator("link")
    @classmethod
    def valid_link(cls, value):
        return validate_link(value)


class TaskResource(ResourceCreate):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    id: int
    task_id: int


class TaskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    id: Optional[int]
    project_id: int
    title: Optional[StrictStr] = None
    description: Optional[StrictStr] = None
    assigned_time: Optional[AwareDatetime] = None
    due_date: Optional[AwareDatetime] = None
    user_id: int
    status: (
        Literal[
            "pending-accept",
            "to-do",
            "on-going",
            "in-review",
            "rework-requested",
            "done",
        ]
        | None
    )
    personal: bool
    parent_task_id: Optional[int]
    sprint_id: Optional[int]
    purpose_id: Optional[int]
    resources: Optional[list[TaskResource]]
    review: Optional[StrictStr] = None

    @model_validator(mode="after")
    def valid_task(self):
        if self.description is not None and not self.description.strip():
            raise ValueError("description must not be blank")
        if (
            self.due_date is not None
            and self.assigned_time is not None
            and self.due_date < self.assigned_time
        ):
            raise ValueError("due_date cannot precede assigned_time")
        if any(resource.task_id != self.id for resource in self.resources):
            raise ValueError("Resources must belong to the returned task")
        if self.parent_task_id == self.id:
            raise ValueError("A task cannot be its own parent")
        return self

    @field_validator("due_date", "assigned_time", mode="before")
    @classmethod
    def ensure_timezone(cls, v):
        if isinstance(v, str):
            dt = datetime.fromisoformat(v)
            if dt.tzinfo is None:
                return dt.replace(tzinfo=timezone.utc)
        elif isinstance(v, datetime) and v.tzinfo is None:
            return v.replace(tzinfo=timezone.utc)
        return v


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


HTTP_LINK = TypeAdapter(AnyHttpUrl)


def validate_link(value):
    if value != value.strip() or any(char.isspace() for char in value):
        raise ValueError("Resource link must not contain whitespace")
    # Resource does not need to be a HTTP/HTTPS link, but if it is, validate it as a URL
    if value.startswith("http://") or value.startswith("https://"):
        HTTP_LINK.validate_python(value)
    return value


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Optional[StrictStr] = None
    description: Optional[StrictStr] = None
    due_date: AwareDatetime
    user_id: int
    personal: bool = False
    is_rework: bool = False
    parent_task_id: Optional[int] = None
    sprint_id: Optional[int] = None
    purpose_id: Optional[int] = None
    resources: list[StrictStr] = Field(default_factory=list)

    @model_validator(mode="after")
    def valid_rework(self):
        if self.personal:
            if self.title is None:
                raise ValueError("A personal task must have a title")
            if self.description is not None and not self.description.strip():
                raise ValueError("description must not be blank")
        elif self.description is None or not self.description.strip():
            raise ValueError("description must not be blank")

        if self.is_rework:
            if self.parent_task_id is None:
                raise ValueError("A rework task must specify parent_task_id")
            if self.personal:
                raise ValueError("A rework task must be a project task")
            if not self.description.strip():
                raise ValueError("A rework task requires a non-empty description")
        return self

    @field_validator("title")
    @classmethod
    def valid_title(cls, value):
        if value is not None:
            if not value.strip():
                raise ValueError("title must not be blank")
            if len(value) > 100:
                raise ValueError("title must be at most 100 characters")
        return value

    @field_validator("resources")
    @classmethod
    def valid_resources(cls, values):
        return [validate_link(value) for value in values]


class TaskUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Optional[StrictStr] = None
    description: Optional[StrictStr] = None
    due_date: Optional[AwareDatetime] = None
    user_id: Optional[int] = None
    parent_task_id: Optional[int] = None
    sprint_id: Optional[int] = None
    purpose_id: Optional[int] = None

    @field_validator("title")
    @classmethod
    def valid_title(cls, value):
        if value is not None:
            if not value.strip():
                raise ValueError("title must not be blank")
            if len(value) > 100:
                raise ValueError("title must be at most 100 characters")
        return value

    @model_validator(mode="after")
    def valid_patch(self):
        if not self.model_fields_set:
            raise ValueError("At least one metadata field is required")
        for field in ("title", "due_date", "user_id"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        if self.description is not None and not self.description.strip():
            raise ValueError("description must not be blank")
        return self


class EditTaskRequest(BaseModel):
    task: TaskResponse = Field(..., description="The task data to be updated")
    feedback: AssignmentFeedbackResponse | None = Field(
        None, description="Optional feedback data associated with the task"
    )
