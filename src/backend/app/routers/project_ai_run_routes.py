"""HTTP mapping shared by the existing manual AI triggers."""

from contextlib import contextmanager
from math import ceil

from fastapi import Header, HTTPException
from fastapi.responses import JSONResponse

from ..services.ai.activity import AlreadyRunning, track_request
from ..services.ai.feature import project_byo_enabled
from ..utils.auth_token import get_project_ai_user_id
from ..services.ai.project_runs import ProjectRuns
from ..services.projects.repository import ProjectSettingsError


@contextmanager
def manual_ai_request(user_id, project_id, kind, **details):
    try:
        with track_request(user_id, project_id, kind, **details):
            yield
    except AlreadyRunning:
        raise HTTPException(429, "This AI request is already running.") from None


def get_project_runs():
    return ProjectRuns()


def get_project_ai_caller(authorization: str | None = Header(default=None)):
    if project_byo_enabled():
        return get_project_ai_user_id(authorization)
    return None


async def run_project_ai(runs, response, project_id, kind, user_id, caller_id):
    if user_id != caller_id:
        raise HTTPException(403, "You cannot start an AI request as another user.")
    try:
        outcome = await runs.run(project_id, kind, user_id=caller_id)
    except ProjectSettingsError as exc:
        body = {"detail": exc.detail}
        if exc.code:
            body["code"] = exc.code
        return JSONResponse(status_code=exc.status_code, content=body)
    except Exception:
        raise HTTPException(503, "Project AI is temporarily unavailable.") from None

    if outcome.retry_at is not None:
        seconds = max(1, ceil((outcome.retry_at - runs.now()).total_seconds()))
        response.headers["Retry-After"] = str(seconds)
    return {
        "project_id": project_id, "status": outcome.status,
        "message": outcome.message, "reason": outcome.reason,
    }
