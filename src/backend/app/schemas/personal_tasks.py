"""Personal task creation DTOs aligned with UC 2.8 and [Task] schema."""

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
Title = Annotated[StrictStr, Field(min_length=1, max_length=100)]
Description = Annotated[StrictStr, Field(min_length=1)]
HTTP_LINK = TypeAdapter(AnyHttpUrl)


def validate_link(value: str) -> str:
    if value != value.strip() or any(char.isspace() for char in value):
        raise ValueError("Resource link must not contain whitespace")
    HTTP_LINK.validate_python(value)
    return value


class PersonalTaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title
    description: Optional[StrictStr] = None
    due_date: AwareDatetime
    user_id: DatabaseId
    personal: bool = True
    parent_task_id: Optional[DatabaseId] = None
    sprint_id: Optional[DatabaseId] = None
    purpose_id: Optional[DatabaseId] = None
    resources: list[StrictStr] = Field(default_factory=list)

    @field_validator("title")
    @classmethod
    def nonblank_title(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("title must not be blank")
        return value

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and not value.strip():
            raise ValueError("description must not be blank when provided")
        return value

    @field_validator("resources")
    @classmethod
    def valid_resources(cls, values: list[str]) -> list[str]:
        return [validate_link(value) for value in values]


class PersonalTaskUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: DatabaseId
    title: Optional[Title] = None
    description: Optional[Description] = None
    due_date: Optional[AwareDatetime] = None
    status: Optional[Literal["to-do", "on-going", "in-review", "done"]] = None
    parent_task_id: Optional[DatabaseId] = None
    sprint_id: Optional[DatabaseId] = None
    purpose_id: Optional[DatabaseId] = None

    @model_validator(mode="after")
    def valid_patch(self):
        mutable_fields = self.model_fields_set - {"user_id"}
        if not mutable_fields:
            raise ValueError("At least one metadata field is required")
        for field in ("title", "due_date", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        if self.title is not None and not self.title.strip():
            raise ValueError("title must not be blank")
        if self.description is not None and not self.description.strip():
            raise ValueError("description must not be blank")
        return self


class PersonalResourceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: DatabaseId
    link: StrictStr

    @field_validator("link")
    @classmethod
    def valid_link(cls, value: str) -> str:
        return validate_link(value)


class PersonalTaskResource(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    id: DatabaseId
    task_id: DatabaseId
    link: StrictStr

    @field_validator("link")
    @classmethod
    def valid_link(cls, value: str) -> str:
        return validate_link(value)


class PersonalTaskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", revalidate_instances="always")

    id: DatabaseId
    project_id: DatabaseId
    title: Title
    description: Optional[StrictStr] = None
    assigned_time: AwareDatetime
    due_date: AwareDatetime
    user_id: DatabaseId
    status: Literal["pending-accept", "to-do", "on-going", "in-review", "done"]
    personal: bool
    parent_task_id: Optional[DatabaseId] = None
    sprint_id: Optional[DatabaseId] = None
    purpose_id: Optional[DatabaseId] = None
    resources: list[PersonalTaskResource] = Field(default_factory=list)

    @model_validator(mode="after")
    def valid_task(self):
        if not self.title.strip():
            raise ValueError("title must not be blank")
        if self.due_date < self.assigned_time:
            raise ValueError("due_date cannot precede assigned_time")
        if any(resource.task_id != self.id for resource in self.resources):
            raise ValueError("Resources must belong to the returned task")
        if self.parent_task_id == self.id:
            raise ValueError("A task cannot be its own parent")
        return self
