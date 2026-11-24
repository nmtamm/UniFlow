"""HTTP routes for Proactive Notification (UC 2.13).

Follows docs/api-contract/proactive-notification-api-contract.md.
"""

import logging
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from ..schemas.reminder import ReminderRead, RespondRequest, RespondResult, SnoozeRequest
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

    With REMINDER_DEMO_DATA=true the routes run on in-memory demo reminders instead, for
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
    403: {"description": "Not the assignee, or not a manager of that project"},
    404: {"description": "User or reminder does not exist"},
    409: {"description": "The reminder was already answered, e.g. through a chat bot"},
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
    """List the reminders still awaiting an answer, newest first."""
    return execute(lambda: service.list_pending(user_id, project_id, scope))


@router.post(
    "/reminders/{reminder_id}/respond",
    response_model=RespondResult,
    responses=ERRORS,
)
def respond_to_reminder(reminder_id: PathId, request: RespondRequest, service: Service):
    """Record Yes/No; a Yes also promotes the task to-do -> on-going."""
    return execute(lambda: service.respond(reminder_id, request))


@router.post(
    "/reminders/{reminder_id}/snooze",
    response_model=ReminderRead,
    responses=ERRORS,
)
def snooze_reminder(reminder_id: PathId, request: SnoozeRequest, service: Service):
    """Postpone the next reminder without recording an answer."""
    return execute(lambda: service.snooze(reminder_id, request.minutes))
