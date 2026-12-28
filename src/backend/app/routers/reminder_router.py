import logging

from typing import Annotated, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Path, Query

# Import necessary schemas
from ..schemas.reminder import (
    ReminderRead,
)

# Import necessary services
from ..services.reminders.service import ReminderService
from ..error.reminder import ReminderError
from ..utils.auth_token import get_current_user_id

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Reminder"])
Scope = Annotated[Literal["self", "team"], Query()]


@router.get(
    "/{user_id}/reminders",
    response_model=list[ReminderRead],
    summary="List reminders for a user",
)
async def list_reminders(
    user_id: int,
    project_id: int,
    authenticated_user_id: Annotated[int, Depends(get_current_user_id)],
    scope: Scope = "self",
):
    """List the reminders aimed at this user, newest baseline first.

    scope='self' is the member window (to-do / on-going); scope='team'
    is the manager window (in-review) over the projects they manage.
    """
    if authenticated_user_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Authenticated user does not match path user_id.",
        )
    try:
        return await ReminderService().list_pending(user_id, project_id, scope)
    except ReminderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/{user_id}/projects/{project_id}/reminders/read",
    status_code=204,
    summary="Mark unread reminder flags as read for a user's selected project",
)
async def mark_reminders_read(
    user_id: int,
    project_id: int,
    authenticated_user_id: Annotated[int, Depends(get_current_user_id)],
):
    """Mark unread reminder flags as read for this user's selected projects."""
    if authenticated_user_id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Authenticated user does not match path user_id.",
        )
    await ReminderService().mark_read(user_id, project_id)
    return None
