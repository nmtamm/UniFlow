"""Authenticated REST endpoints for project-owned Gemini keys."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, SecretStr

from ..services.ai.key_service import ProjectKeyService
from ..services.projects.repository import ProjectSettingsError
from ..utils.auth_token import get_project_ai_user_id

from fastapi.routing import APIRoute


class ProjectKeyRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            try:
                response = await handler(request)
                response.headers["Cache-Control"] = "no-store"
                return response
            except ProjectSettingsError as exc:
                body = {"detail": exc.detail}
                if exc.code is not None:
                    body["code"] = exc.code
                return JSONResponse(
                    status_code=exc.status_code,
                    content=body,
                    headers={"Cache-Control": "no-store"},
                )
            except RequestValidationError:
                return JSONResponse(
                    status_code=422,
                    content={
                        "code": "api_key_malformed",
                        "detail": "Invalid key request.",
                    },
                    headers={"Cache-Control": "no-store"},
                )
            except HTTPException:
                raise
            except Exception:
                return JSONResponse(
                    status_code=503,
                    content={"detail": "Project AI key storage is unavailable."},
                    headers={"Cache-Control": "no-store"},
                )

        return handle


class KeyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    api_key: SecretStr


class KeyRow(BaseModel):
    id: int
    key_hint: str


class KeyCollection(BaseModel):
    limits_unlocked: bool
    keys: list[KeyRow]


class KeyVerdict(BaseModel):
    valid: bool
    detail: str


def require_matching_user(
    user_id: int,
    token_user_id: Annotated[int, Depends(get_project_ai_user_id)],
) -> int:
    if token_user_id != user_id:
        raise HTTPException(status_code=403, detail="User mismatch.")
    return user_id


router = APIRouter(
    tags=["Project AI Keys"],
    route_class=ProjectKeyRoute,
    dependencies=[Depends(require_matching_user)],
)


def get_project_key_service():
    return ProjectKeyService()


Service = Annotated[ProjectKeyService, Depends(get_project_key_service)]


def get_authorized_user_id(
    user_id: int, caller_id: Annotated[int, Depends(get_project_ai_user_id)]
) -> int:
    if user_id != caller_id:
        raise HTTPException(403, "You cannot manage keys as another user.")
    return caller_id


AuthorizedUser = Annotated[int, Depends(get_authorized_user_id)]
Caller = Annotated[int, Depends(get_project_ai_user_id)]


@router.get(
    "/{user_id}/projects/{project_id}/ai-keys",
    response_model=KeyCollection,
    summary="List all AI keys for a user in a project",
)
def list_keys(project_id: int, user_id: AuthorizedUser, service: Service):
    return service.list_keys(project_id, user_id)


@router.post(
    "/{user_id}/projects/{project_id}/ai-keys",
    status_code=201,
    response_model=KeyCollection,
    summary="Add a new AI key for a user in a project",
)
def add_key(project_id: int, body: KeyInput, user_id: AuthorizedUser, service: Service):
    return service.add_key(project_id, user_id, body.api_key.get_secret_value())


@router.delete(
    "/{user_id}/projects/{project_id}/ai-keys/{key_id}",
    status_code=204,
    summary="Delete an AI key for a user in a project",
)
def delete_key(project_id: int, key_id: int, user_id: AuthorizedUser, service: Service):
    service.delete_key(project_id, user_id, key_id)
    return Response(status_code=204)


@router.post(
    "/ai-keys/validate",
    response_model=KeyVerdict,
    summary="Validate an AI key",
)
def validate_key(body: KeyInput, _caller: Caller, service: Service):
    return service.validate(body.api_key.get_secret_value())
