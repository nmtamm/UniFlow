from pydantic import BaseModel, Field
from typing import Optional


class Sprint(BaseModel):
    id: int = Field(..., description="The unique identifier of the sprint.")
    name: str = Field(..., description="The name of the sprint.")
    description: str | None = Field(
        ..., description="A brief description of the sprint."
    )
    start_date: str = Field(
        ..., description="The start date of the sprint in YYYY-MM-DD format."
    )
    end_date: str = Field(
        ..., description="The end date of the sprint in YYYY-MM-DD format."
    )
    project_id: int = Field(
        ...,
        description="The unique identifier of the project associated with the sprint.",
    )
    is_proposed: bool = Field(
        ..., description="Indicates whether this sprint is proposed or not."
    )


class SprintCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: str | None = None
    start_date: str = Field(..., description="Start date in YYYY-MM-DD format.")
    end_date: str = Field(..., description="End date in YYYY-MM-DD format.")


class SprintAssignmentRequest(BaseModel):
    sprint_id: int = Field(..., gt=0)
    task_ids: list[int] = Field(..., min_length=1)


class SprintProposalItem(BaseModel):
    sprint_key: str
    sprint_id: int | None = None
    name: str = Field(..., min_length=1, max_length=100)
    description: str | None = None
    start_date: str
    end_date: str


class SprintProposalAssignment(BaseModel):
    task_id: int
    sprint_key: str | None = None
    reason: str | None = None


class SprintProposalDraft(BaseModel):
    sprints: list[SprintProposalItem]
    assignments: list[SprintProposalAssignment]


class SprintProposal(SprintProposalDraft):
    proposal_id: str


class GeneratedSprint(BaseModel):
    id: int | None = None
    name: str
    description: str | None = None
    start_date: str
    end_date: str
    project_id: int | None = None


class GeneratedSprintProposal(BaseModel):
    sprint: GeneratedSprint
    task_ids: list[int]


class GeneratedSprintProposals(BaseModel):
    proposals: list[GeneratedSprintProposal]
