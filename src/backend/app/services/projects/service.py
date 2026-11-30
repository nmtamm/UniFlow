"""Project use cases and membership-level rules."""

from fastapi import HTTPException, status

from .repository import (
    add_project,
    get_roles,
    get_projects,
    check_project_existence,
    get_project_members,
    get_role,
)


def get_project_member_ids(project_id: int) -> list[int]:
    return [member["user_id"] for member in get_project_members(project_id)]


def require_manager(user_id: int, project_id: int) -> None:
    role = get_role(user_id, project_id)
    if not role or role.strip().lower() != "manager":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only project managers are authorized to organize tasks.",
        )
