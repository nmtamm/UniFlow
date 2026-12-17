import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from ..schemas.auth import (
    LoginRequest,
    LoginResponse,
    MemberResponse,
    RegisterRequest,
    RegisterResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
    UpdateProfileRequest,
    ChangePasswordRequest,
    DeleteAccountRequest,
    AuthSuccessResponse,
)
from ..services.auth.service import (
    AuthError,
    AuthService,
)
from ..services.auth.repository import AuthRepository
from ..utils.auth_token import get_verified_user_id
from ..utils.registration_rate_limit import RegistrationRateLimitedRoute

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Auth"])
registration_router = APIRouter(route_class=RegistrationRateLimitedRoute)


def get_auth_service() -> AuthService:
    return AuthService(backend=AuthRepository())


Service = Annotated[AuthService, Depends(get_auth_service)]


def execute(operation):
    try:
        return operation()
    except AuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Auth operation failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An error occurred while processing authentication.",
        ) from exc


@router.post(
    "/auth/login",
    response_model=LoginResponse,
    summary="Authenticate user and return access token",
)
def login(data: LoginRequest, service: Service):
    return execute(lambda: service.login(data))


@registration_router.post(
    "/auth/register",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user",
)
def register(data: RegisterRequest, service: Service):
    return execute(lambda: service.register(data))


router.include_router(registration_router)


@router.put(
    "/users/{user_id}", response_model=MemberResponse, summary="Update user profile"
)
def update_profile(
    user_id: str,
    data: UpdateProfileRequest,
    service: Service,
    current_user_id: Annotated[int, Depends(get_verified_user_id)],
):
    target_user_id = execute(lambda: AuthService._parse_user_id(user_id))
    if target_user_id != current_user_id:
        raise HTTPException(
            status_code=403, detail="You can only update your own profile."
        )
    return execute(lambda: service.update_profile(user_id, data))


@router.post(
    "/auth/reset-password",
    response_model=ResetPasswordResponse,
    summary="Reset user password",
)
def reset_password(data: ResetPasswordRequest, service: Service):
    return execute(lambda: service.reset_password(data))


@router.get("/auth/check-username", summary="Check if a username exists")
def check_username_exist(username: str, service: Service):
    return execute(lambda: service.check_username_exist(username))


@router.post(
    "/auth/change-password",
    response_model=AuthSuccessResponse,
    summary="Change user password",
)
def change_password(
    data: ChangePasswordRequest,
    service: Service,
    current_user_id: Annotated[int, Depends(get_verified_user_id)],
):
    target_user_id = execute(lambda: AuthService._parse_user_id(data.user_id))
    if target_user_id != current_user_id:
        raise HTTPException(
            status_code=403, detail="You can only change your own password."
        )
    return execute(lambda: service.change_password(data))


@router.delete(
    "/users/{user_id}",
    response_model=AuthSuccessResponse,
    summary="Delete user account",
)
def delete_account(
    user_id: str,
    data: DeleteAccountRequest,
    service: Service,
    current_user_id: Annotated[int, Depends(get_verified_user_id)],
):
    target_user_id = execute(lambda: AuthService._parse_user_id(user_id))
    if target_user_id != current_user_id:
        raise HTTPException(
            status_code=403, detail="You can only delete your own account."
        )
    return execute(lambda: service.delete_account(user_id, data))


@router.post("/users/autocomplete", summary="Query username by search string")
async def autocomplete_usernames(
    query: str, service: AuthService = Depends(get_auth_service)
):
    try:
        return await service.query_username(query)
    except AuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
