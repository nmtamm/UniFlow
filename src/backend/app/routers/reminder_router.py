"""HTTP routes for Proactive Notification (UC 2.13).

Follows prepared_docs/api-contract/proactive-notification-api-contract.md.
"""

import logging
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from ..schemas.reminder import (
    ReminderRead,
    ReminderSettings,
    ReminderSettingsUpdate,
)
from ..services.reminders.repository import DatabaseReminderBackend
from ..services.reminders.service import ReminderError, ReminderService


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Proactive Notification"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
QueryId = Annotated[int, Query(gt=0, le=2147483647)]
Scope = Annotated[Literal["self", "team"], Query()]


def get_reminder_service() -> ReminderService:
    """Connect DatabaseReminderBackend for live requests."""
    return ReminderService(backend=DatabaseReminderBackend())


Service = Annotated[ReminderService, Depends(get_reminder_service)]


def execute(operation):
    try:
        return operation()
    except ReminderError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc
    except Exception as exc:
        logger.exception("Reminder request failed")
        raise HTTPException(500, "Unable to process reminder request.") from exc


ERRORS = {
    403: {"description": "Not a manager or outside managed project scope"},
    404: {"description": "User, project or task does not exist"},
    422: {"description": "Invalid request body or path parameter"},
    502: {"description": "Invalid reminder integration result"},
    503: {"description": "Reminder repository is not implemented or unavailable"},
}


@router.get(
    "/{user_id}/reminders",
    response_model=list[ReminderRead],
    responses=ERRORS,
)
def list_reminders(
    user_id: PathId,
    service: Service,
    project_id: Optional[QueryId] = None,
    scope: Scope = "self",
):
    """List the reminders aimed at this user, newest baseline first.

    scope='self' is the member window (to-do / on-going); scope='team'
    is the manager window (in-review) over the projects they manage.
    """
    return execute(lambda: service.list_pending(user_id, project_id, scope))


@router.post(
    "/{user_id}/reminders/read",
    status_code=204,
    responses=ERRORS,
)
def mark_reminders_read(
    user_id: PathId,
    service: Service,
    project_id: Optional[QueryId] = None,
):
    """Mark unread reminder flags as read for this user's selected projects."""
    execute(lambda: service.mark_read(user_id, project_id))
    return None


@router.get(
    "/{user_id}/projects/{project_id}/reminder-settings",
    response_model=ReminderSettings,
    responses=ERRORS,
)
def get_reminder_settings(user_id: PathId, project_id: PathId, service: Service):
    """Read the project's reminder cadence. Managers only."""
    return execute(lambda: service.get_settings(user_id, project_id))


@router.patch(
    "/{user_id}/projects/{project_id}/reminder-settings",
    response_model=ReminderSettings,
    responses=ERRORS,
)
def update_reminder_settings(
    user_id: PathId,
    project_id: PathId,
    request: ReminderSettingsUpdate,
    service: Service,
):
    """Change the cadence. Whole minutes, at least 30; the schema rejects anything else."""
    return execute(
        lambda: service.update_settings(user_id, project_id, request.interval_minutes)
    )