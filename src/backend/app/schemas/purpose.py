from pydantic import BaseModel, Field


class Purpose(BaseModel):
    id: int = Field(..., description="The unique identifier of the purpose.")
    description: str = Field(..., description="A brief description of the purpose.")
    project_id: int = Field(
        ..., description="The ID of the project this purpose belongs to."
    )
    is_proposed: bool = Field(
        ..., description="Indicates whether this purpose is proposed or not."
    )


class PurposeCreate(BaseModel):
    description: str = Field(..., min_length=1)


class PurposeAssignmentRequest(BaseModel):
    purpose_id: int = Field(..., gt=0)
    task_ids: list[int] = Field(..., min_length=1)


class PurposeProposalItem(BaseModel):
    purpose_key: str
    purpose_id: int | None = None
    description: str


class PurposeProposalAssignment(BaseModel):
    task_id: int
    purpose_key: str | None = None
    reason: str | None = None


class PurposeProposalDraft(BaseModel):
    purposes: list[PurposeProposalItem]
    assignments: list[PurposeProposalAssignment]


class PurposeProposal(PurposeProposalDraft):
    proposal_id: str
