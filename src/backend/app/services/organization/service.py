"""Project organization use cases and validation."""

from datetime import date

from fastapi import HTTPException, status

from ..projects.service import require_manager
from .repository import (
    apply_purpose_proposal_to_db,
    apply_sprint_proposal_to_db,
    assign_tasks_to_purpose,
    assign_tasks_to_sprint,
    create_purpose,
    create_sprint,
    get_project_purposes,
    get_project_sprints,
    get_unpurposed_tasks,
    get_unsprinted_tasks,
)

def validate_sprint_dates(start_date: str, end_date: str) -> None:
    try:
        start = date.fromisoformat(start_date[:10])
        end = date.fromisoformat(end_date[:10])
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Sprint dates must be valid YYYY-MM-DD values.",
        ) from exc
    if end < start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End date must be on or after start date.",
        )
