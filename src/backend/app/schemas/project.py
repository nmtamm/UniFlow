from pydantic import BaseModel, Field


class ProjectMember(BaseModel):
    user_name: str = Field(..., description="Name of the project member")
    messaging_account_id: str = Field(
        ..., description="Messaging account ID of the project member"
    )
    role: int = Field(..., description="Role of the project member in the project")


class AddProjectRequest(BaseModel):
    members: list[ProjectMember] = Field(
        ..., description="List of project members to be added to the project"
    )


