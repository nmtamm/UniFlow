"""Manual assignment DTOs aligned with UC 2.7 / architecture scenario 7."""

from typing import Annotated, Literal, Optional

from pydantic import (
    AnyHttpUrl,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictStr,
    TypeAdapter,
    field_validator,
    model_validator,
)

DatabaseId = Annotated[int, Field(strict=True, gt=0, le=2147483647)]
HTTP_LINK = TypeAdapter(AnyHttpUrl)


def validate_link(value):
    if value != value.strip() or any(char.isspace() for char in value):
        raise ValueError("Resource link must not contain whitespace")
    # Resource does not need to be a HTTP/HTTPS link, but if it is, validate it as a URL
    if value.startswith("http://") or value.startswith("https://"):
        HTTP_LINK.validate_python(value)
    return value


class ManualTaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Optional[StrictStr] = None
    description: Optional[StrictStr] = None
    due_date: AwareDatetime
    user_id: DatabaseId
    personal: bool = False
    is_rework: bool = False
    parent_task_id: Optional[DatabaseId] = None
    sprint_id: Optional[DatabaseId] = None
    purpose_id: Optional[DatabaseId] = None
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


class ManualTaskUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Optional[StrictStr] = None
    description: Optional[StrictStr] = None
    due_date: Optional[AwareDatetime] = None
    user_id: Optional[DatabaseId] = None
    parent_task_id: Optional[DatabaseId] = None
    sprint_id: Optional[DatabaseId] = None
    purpose_id: Optional[DatabaseId] = None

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


class ResourceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    link: StrictStr

    @field_validator("link")
    @classmethod
    def valid_link(cls, value):
        return validate_link(value)


class TaskResource(ResourceCreate):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    id: DatabaseId
    task_id: DatabaseId


class ManualTaskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    id: DatabaseId
    project_id: DatabaseId
    title: Optional[StrictStr] = None
    description: Optional[StrictStr] = None
    assigned_time: AwareDatetime
    due_date: AwareDatetime
    user_id: DatabaseId
    status: Literal[
        "pending-accept", "to-do", "on-going", "in-review", "rework-requested", "done"
    ]
    personal: bool
    parent_task_id: Optional[DatabaseId]
    sprint_id: Optional[DatabaseId]
    purpose_id: Optional[DatabaseId]
    resources: list[TaskResource]
    review: Optional[StrictStr] = None

    @model_validator(mode="after")
    def valid_task(self):
        if self.description is not None and not self.description.strip():
            raise ValueError("description must not be blank")
        if self.due_date < self.assigned_time:
            raise ValueError("due_date cannot precede assigned_time")
        if any(resource.task_id != self.id for resource in self.resources):
            raise ValueError("Resources must belong to the returned task")
        if self.parent_task_id == self.id:
            raise ValueError("A task cannot be its own parent")
        return self
