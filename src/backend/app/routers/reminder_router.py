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
    RespondRequest,
    RespondResult,
)
from ..services.reminder_fixtures import demo_backend, demo_enabled
from ..services.reminder_services import ReminderError, ReminderService


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Proactive Notification"])
PathId = Annotated[int, Path(gt=0, le=2147483647)]
QueryId = Annotated[int, Query(gt=0, le=2147483647)]
Scope = Annotated[Literal["self", "team"], Query()]


def get_reminder_service() -> ReminderService:
    """Wire the implemented ReminderRepository in here once the database task ships it.

    No repository exists yet, so every route answers 503. The persistence contract the
    repository has to satisfy is ReminderBackend in app/services/reminder_services.py.

    With REMINDER_DEMO_DATA=true the routes run on in-memory demo data instead, for
    manual testing without a database. See app/services/reminder_fixtures.py.
    """
    if demo_enabled():
        return ReminderService(demo_backend)
    return ReminderService()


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
    403: {"description": "Not the assignee, not a manager, or a manager's own reminder"},
    404: {"description": "User, project or task does not exist"},
    409: {"description": "The task already moved on, e.g. through a chat bot"},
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
    """List the reminders aimed at this user, newest-assigned first.

    scope='self' is the member window (to-do / on-going / rework_requested); scope='team'
    is the manager window (in-review) over the projects they manage.
    """
    return execute(lambda: service.list_pending(user_id, project_id, scope))


@router.post(
    "/{user_id}/reminders/{task_id}/respond",
    response_model=RespondResult,
    responses=ERRORS,
)
def respond_to_reminder(
    user_id: PathId, task_id: PathId, request: RespondRequest, service: Service
):
    """Record the assignee's Yes/No; a Yes also promotes the task to-do -> on-going."""
    return execute(lambda: service.respond(user_id, task_id, request))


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
