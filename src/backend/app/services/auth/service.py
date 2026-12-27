import asyncio
import logging
import re
from typing import Any, Callable, Optional, Protocol

try:
    import bcrypt
except ImportError:
    bcrypt = None

# Import all necessary schemas
from ...schemas.auth import (
    AuthSuccessResponse,
    ChangePasswordRequest,
    DeleteAccountRequest,
    LoginRequest,
    LoginResponse,
    MemberResponse,
    RegisterRequest,
    RegisterResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
    UpdateProfileRequest,
)
from .full_name import full_name_error, normalize_full_name
from .password import normalize_password, password_error

# Import all necessary repositories
from ..database_services import DatabaseServices

# Import utility functions
from ...utils.auth_token import create_access_token

# Import all necessary error classes
from ...error.auth import AuthError, AuthRepositoryUnavailable, DuplicateUsernameError

logger = logging.getLogger(__name__)

# Random, non-account hash with the same bcrypt cost as newly registered users.
_DUMMY_LOGIN_HASH = "$2b$12$rEn.yjEVtk6HIU/24zLVTeTarAwMg0CRIrfsHlUlFaNq1Q5IbbZZ2"


class AuthBackend(Protocol):
    """Persistence operations required by authentication use cases."""

    def get_login_user(self, username: str) -> Any: ...

    def create_user(self, username: str, password_hash: str, full_name: str) -> int: ...

    def get_profile_user(self, user_id: int) -> Any: ...

    def get_username_user(self, username: str) -> Any: ...

    def username_exists(self, username: str) -> bool: ...

    def get_user_password(self, user_id: int) -> Any: ...

    def find_username_exact(self, username: str) -> Any: ...

    def update_user(self, user_id: int, updates: dict[str, str]) -> bool: ...

    def query_username(self, query: str) -> list[str]: ...

    def delete_account(
        self, user_id: int, password_matches: Callable[[str], bool]
    ) -> str: ...

    def get_user_by_username(self, username: str) -> Any: ...


class AuthService:
    """Authentication use cases and policy, delegated to an auth backend."""


    def __init__(self, backend: Optional[AuthBackend] = None):
        self.database_services = DatabaseServices()
        self.backend = backend if backend is not None else self.database_services.auth

    def _translate_backend_errors(self, operation: Callable, *args, **kwargs):
        try:
            return operation(*args, **kwargs)
        except AuthRepositoryUnavailable as exc:
            raise AuthError(503, "Unable to connect to the database.") from exc

    @staticmethod
    def hash_password(password: str) -> str:
        """Hash with bcrypt only; never silently downgrade password storage."""
        if bcrypt is None:
            raise AuthError(
                503, "Password service is unavailable. Please try again later."
            )
        password = normalize_password(password)
        if error := password_error(password, new=False):
            raise AuthError(400, error)
        salt = bcrypt.gensalt(rounds=12)
        return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")

    @staticmethod
    def verify_password(plain_password: str, hashed_or_plain: str) -> bool:
        """Verify bcrypt hashes and legacy plaintext passwords."""
        if bcrypt is None:
            raise AuthError(
                503, "Password service is unavailable. Please try again later."
            )
        plain_password = normalize_password(plain_password)
        if error := password_error(plain_password, new=False):
            raise AuthError(400, error)
        if hashed_or_plain.startswith(("$2a$", "$2b$", "$2y$")):
            try:
                return bcrypt.checkpw(
                    plain_password.encode("utf-8"),
                    hashed_or_plain.encode("utf-8"),
                )
            except ValueError:
                return False
        return plain_password == normalize_password(hashed_or_plain)

    @staticmethod
    def get_initials(name: str) -> str:
        """Create initials from the first and last words in a display name."""
        words = name.strip().split()
        if not words:
            return "?"
        if len(words) == 1:
            return words[0][0].upper()
        return f"{words[0][0]}{words[-1][0]}".upper()

    @classmethod
    def create_member_response(
        cls, user_id: int, username: str, full_name: Optional[str] = None
    ) -> MemberResponse:
        """Convert user identity data into the API's member representation."""
        display_name = full_name if full_name else username
        return MemberResponse(
            id=user_id,
            name=username,
            fullName=display_name,
            initials=cls.get_initials(display_name),
        )

    def login(self, data: LoginRequest) -> LoginResponse:
        username = data.username.strip()
        password = normalize_password(data.password)
        if error := password_error(password, new=False):
            raise AuthError(400, error)
        user = self._translate_backend_errors(self.backend.get_login_user, username)

        if user is not None and user.user_name != username:
            user = None
        uses_bcrypt = user is not None and user.password.startswith(("$2a$", "$2b$", "$2y$"))
        if user is None or not self.verify_password(password, user.password):
            # Avoid a fast failure for unknown usernames or legacy plaintext records.
            if not uses_bcrypt:
                self.verify_password(password, _DUMMY_LOGIN_HASH)
            raise AuthError(401, "Username or password is incorrect.")

        if not uses_bcrypt:
            self._translate_backend_errors(
                self.backend.update_user,
                user.id,
                {"password": self.hash_password(password)},
            )

        member = self.create_member_response(
            user_id=user.id,
            username=user.user_name,
            full_name=user.fullname,
        )
        return LoginResponse(user=member, token=create_access_token(member.id))

    def register(self, data: RegisterRequest) -> RegisterResponse:
        username = data.username.strip()
        full_name = normalize_full_name(data.full_name)
        password = normalize_password(data.password)

        if not username:
            raise AuthError(400, "Username cannot be empty.")
        if len(username) < 5:
            raise AuthError(400, "Username must be at least 5 characters long.")
        if len(username) > 24:
            raise AuthError(400, "Username must be at most 24 characters long.")
        if not re.fullmatch(r"[A-Za-z0-9_-]+", username):
            raise AuthError(
                400,
                "Username can only contain Latin letters, digits, underscores or dashes.",
            )
        if error := full_name_error(full_name):
            raise AuthError(400, error)
        if error := password_error(password):
            raise AuthError(400, error)
        if self._translate_backend_errors(self.backend.username_exists, username):
            raise AuthError(400, "This username is already taken.")

        try:
            user_id = self._translate_backend_errors(
                self.backend.create_user,
                username,
                self.hash_password(password),
                full_name,
            )
        except DuplicateUsernameError as exc:
            raise AuthError(400, "This username is already taken.") from exc

        member = self.create_member_response(user_id, username, full_name)
        return RegisterResponse(user=member, token=create_access_token(member.id))

    def update_profile(
        self, user_id: str, data: UpdateProfileRequest
    ) -> MemberResponse:
        full_name = normalize_full_name(data.full_name)
        if error := full_name_error(full_name):
            raise AuthError(400, error)

        db_user_id = self._parse_user_id(user_id)
        user = self._translate_backend_errors(self.backend.get_profile_user, db_user_id)
        if not user:
            raise AuthError(404, "User not found.")

        self._translate_backend_errors(
            self.backend.update_user, db_user_id, {"fullname": full_name}
        )
        return self.create_member_response(
            user_id=user.id,
            username=user.user_name,
            full_name=full_name,
        )

    def reset_password(self, data: ResetPasswordRequest) -> ResetPasswordResponse:
        username = data.username.strip()
        new_password = normalize_password(data.new_password)
        if error := password_error(new_password):
            raise AuthError(400, error)
        user = self._translate_backend_errors(self.backend.get_username_user, username)

        if not user or user[2] != username:
            raise AuthError(404, "Account not found.")
        if self.verify_password(new_password, user[1]):
            raise AuthError(
                400, "New password must be different from current password."
            )

        self._translate_backend_errors(
            self.backend.update_user,
            user[0],
            {"password": self.hash_password(new_password)},
        )
        return ResetPasswordResponse(
            message="Password reset successfully! You can now sign in with your new password."
        )

    def check_username_exist(self, username: str) -> bool:
        cleaned_username = username.strip()
        if not cleaned_username:
            raise AuthError(400, "Username cannot be empty.")

        user = self._translate_backend_errors(
            self.backend.find_username_exact, cleaned_username
        )
        exists = user is not None and user[1] == cleaned_username
        if not exists:
            raise AuthError(404, "Account not found.")
        return exists

    async def query_username(self, query: str) -> list[str]:
        return await asyncio.to_thread(self.backend.query_username, query)

    def get_user_by_username(self, username: str) -> Any:
        user = self._translate_backend_errors(
            self.backend.get_user_by_username, username
        )
        if not user:
            raise AuthError(404, "Account not found.")

    @staticmethod
    def _parse_user_id(user_id: int | str) -> int:
        if isinstance(user_id, int):
            return user_id
        raw_id = (
            user_id[2:]
            if isinstance(user_id, str) and user_id.startswith("u_")
            else str(user_id)
        )
        try:
            return int(raw_id)
        except ValueError as exc:
            raise AuthError(400, "Invalid user_id.") from exc

    def change_password(self, data: ChangePasswordRequest) -> AuthSuccessResponse:
        user_id = self._parse_user_id(data.user_id)
        current_password = normalize_password(data.current_password)
        new_password = normalize_password(data.new_password)
        if error := password_error(current_password, new=False):
            raise AuthError(400, error)
        if error := password_error(new_password):
            raise AuthError(400, error)
        user = self._translate_backend_errors(self.backend.get_user_password, user_id)

        if not user:
            raise AuthError(404, "User not found.")
        if not self.verify_password(current_password, user[1]):
            raise AuthError(401, "Current password is incorrect.")
        if new_password == current_password or self.verify_password(
            new_password, user[1]
        ):
            raise AuthError(
                400, "New password must be different from current password."
            )

        self._translate_backend_errors(
            self.backend.update_user,
            user_id,
            {"password": self.hash_password(new_password)},
        )
        return AuthSuccessResponse(success=True)

    def delete_account(
        self, user_id: str, data: DeleteAccountRequest
    ) -> AuthSuccessResponse:
        db_user_id = self._parse_user_id(user_id)
        password = normalize_password(data.password)
        if error := password_error(password, new=False):
            raise AuthError(400, error)
        try:
            # Step 1: Verify user exists and password is correct
            user = self._translate_backend_errors(
                self.backend.get_user_password, db_user_id
            )
            if not user or not self.verify_password(password, user[1]):
                raise AuthError(401, "Incorrect password.")

            # Step 2: Get all projects associated with the user
            projects = self.database_services.projects.get_projects(db_user_id)

            if projects:
                names = ", ".join(project["name"] for project in projects)
                membership = "this project" if len(projects) == 1 else "these projects"
                raise AuthError(
                    409,
                    f"Your account could not be deleted because you still belong to {membership}: {names}. "
                    "Ask each project manager to remove you, then come back here and try again.",
                )

            # Step 3: Delete account
            result = self.database_services.auth.delete_account(db_user_id)
            if not result:
                raise AuthError(401, "Incorrect password.")
        except AuthError:
            raise
        except Exception as exc:
            logger.exception("Error deleting user account")
            raise AuthError(500, "Unable to delete user account.") from exc
        return AuthSuccessResponse(success=True)
