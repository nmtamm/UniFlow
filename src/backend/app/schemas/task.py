from pydantic import BaseModel, Field


class Task(BaseModel):
    description: str = Field(..., description="Description of the task")
    assigned_time: str = Field(..., description="Time assigned to the task")
    due_date: str = Field(..., description="Due date of the task")
    user_id: str = Field(..., description="ID of the user assigned to the task")
    sprint_id: str = Field(..., description="ID of the sprint associated with the task")
    purpose: str = Field(..., description="Purpose of the task")
    attachments: list[str] = Field(
        ..., description="List of attachment URLs associated with the task"
    )


class GeminiResponse(BaseModel):
    tasks: list[Task] = Field(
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
