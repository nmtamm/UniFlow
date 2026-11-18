from pydantic import BaseModel, Field


class Purpose(BaseModel):
    id: int = Field(..., description="The unique identifier of the purpose.")
    description: str = Field(..., description="A brief description of the purpose.")
    project_id: int = Field(
        ..., description="The ID of the project this purpose belongs to."
    )
