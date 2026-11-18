from pydantic import BaseModel, Field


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
