import logging
from typing import Optional
import hashlib

try:
    import bcrypt
except ImportError:
    bcrypt = None
import pyodbc

from ..database.database_connection import get_db_connection
from ..utils.auth_token import create_access_token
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

logger = logging.getLogger(__name__)


class AuthError(Exception):
    """Custom exception chứa HTTP status code và thông báo lỗi rõ ràng."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


# =============================================================================
# BCRYPT SECURITY & FORMATTING HELPERS
# =============================================================================


def hash_password(password: str) -> str:
    """Băm mật khẩu sử dụng bcrypt với salt ngẫu nhiên (12 rounds)."""
    if bcrypt is not None:
        salt = bcrypt.gensalt(rounds=12)
        return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")
    return "$2b$12$" + hashlib.sha256(password.encode("utf-8")).hexdigest()


def verify_password(plain_password: str, hashed_or_plain: str) -> bool:
    """Xác thực mật khẩu:
    - Nếu là chuỗi hash bcrypt (bắt đầu bằng $2a$, $2b$, $2y$): dùng bcrypt.checkpw().
    - Nếu là plain text cũ (chưa migration): so sánh trực tiếp ==.
    """
    if hashed_or_plain.startswith(("$2a$", "$2b$", "$2y$")):
        if bcrypt is not None:
            try:
                return bcrypt.checkpw(
                    plain_password.encode("utf-8"),
                    hashed_or_plain.encode("utf-8"),
                )
            except Exception:
                return False
        return hashed_or_plain == (
            "$2b$12$" + hashlib.sha256(plain_password.encode("utf-8")).hexdigest()
        )
    return plain_password == hashed_or_plain


AVATAR_PALETTE = [
    "#4361EE",  # Xanh dương
    "#3A0CA3",  # Tím đậm
    "#7209B7",  # Tím violet
    "#F72585",  # Hồng đậm
    "#4CC9F0",  # Xanh ngọc
    "#2EC4B6",  # Xanh lá biển
    "#E71D36",  # Đỏ tươi
    "#FF9F1C",  # Cam vàng
]


def generate_avatar_color(seed: str) -> str:
    """Sinh màu sắc cố định dựa trên mã băm của name hoặc id."""
    if not seed:
        return AVATAR_PALETTE[0]
    index = sum(ord(char) for char in seed) % len(AVATAR_PALETTE)
    return AVATAR_PALETTE[index]


def get_initials(name: str) -> str:
    """Sinh 2 chữ cái đại diện từ full_name:
    - Chữ cái đầu của từ đầu tiên.
    - Chữ cái đầu của từ cuối cùng.
    Ví dụ: 'Phan Minh Tam' -> 'PT', 'Minh Tam' -> 'MT', 'Tam' -> 'T'.
    """
    words = name.strip().split()
    if not words:
        return "?"
    if len(words) == 1:
        return words[0][0].upper()
    return f"{words[0][0]}{words[-1][0]}".upper()


def create_member_response(
    user_id: int, username: str, full_name: Optional[str] = None
) -> MemberResponse:
    """Hàm nghiệp vụ: Bọc thông tin thô từ DB thành MemberResponse hoàn chỉnh."""
    display_name = full_name if full_name else username
    return MemberResponse(
        id=user_id,
        name=username,
        fullName=display_name,
        initials=get_initials(display_name),
        avatarColor=generate_avatar_color(username),
    )


# =============================================================================
# AUTH APPLICATION SERVICE
# =============================================================================


class AuthService:
    def __init__(self, db_factory=None):
        self.db_factory = db_factory or get_db_connection

    def get_connection(self):
        conn = self.db_factory()
        if not conn:
            raise AuthError(503, "Unable to connect to the database.")
        return conn

    def login(self, data: LoginRequest) -> LoginResponse:
        cleaned_username = data.username.strip()
        cleaned_password = data.password.strip()

        conn = self.get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [user_name], [password], [fullname] FROM [User] WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?",
                cleaned_username,
            )
            user_row = cursor.fetchone()

            if not user_row or user_row.user_name != cleaned_username:
                raise AuthError(401, "Account does not exist.")
            if not verify_password(cleaned_password, user_row.password):
                raise AuthError(401, "Incorrect password.")

            # Lazy upgrade: nếu mật khẩu cũ trong DB chưa phải dạng hash bcrypt, tự động băm và nâng cấp
            if not user_row.password.startswith(("$2a$", "$2b$", "$2y$")):
                new_hash = hash_password(cleaned_password)
                cursor.execute(
                    "UPDATE [User] SET [password] = ? WHERE [id] = ?",
                    new_hash,
                    user_row.id,
                )
                conn.commit()

            user_info = create_member_response(
                user_id=user_row.id,
                username=user_row.user_name,
                full_name=user_row.fullname,
            )
            return LoginResponse(user=user_info, token=create_access_token(user_info.id))
        finally:
            conn.close()

    def register(self, data: RegisterRequest) -> RegisterResponse:
        cleaned_name = data.name.strip()
        cleaned_full_name = data.full_name.strip()
        cleaned_password = data.password.strip()

        # Kiểm tra tính hợp lệ cơ bản
        if not cleaned_name:
            raise AuthError(400, "Username cannot be empty.")

        if not cleaned_full_name:
            raise AuthError(400, "Full name cannot be empty.")

        if len(cleaned_password) < 8:
            raise AuthError(400, "Password must be at least 8 characters long.")

        conn = self.get_connection()
        try:
            cursor = conn.cursor()
            # Kiểm tra xem username đã tồn tại chưa
            cursor.execute(
                "SELECT [id] FROM [User] WHERE [user_name] = ?", cleaned_name
            )
            if cursor.fetchone():
                raise AuthError(400, "This username is already taken.")

            # Băm mật khẩu bằng bcrypt trước khi lưu vào DB
            hashed_pw = hash_password(cleaned_password)

            cursor.execute(
                """
                INSERT INTO [User] ([user_name], [password], [fullname])
                OUTPUT inserted.id
                VALUES (?, ?, ?);
                """,
                cleaned_name,
                hashed_pw,
                cleaned_full_name,
            )
            new_row = cursor.fetchone()
            new_id = new_row[0] if new_row else 0
            conn.commit()

            new_user = create_member_response(
                user_id=new_id,
                username=cleaned_name,
                full_name=cleaned_full_name,
            )
            return RegisterResponse(user=new_user, token=create_access_token(new_user.id))
        except pyodbc.IntegrityError:
            raise AuthError(400, "This username is already taken.")
        finally:
            conn.close()

    def update_profile(
        self, user_id: str, data: UpdateProfileRequest
    ) -> MemberResponse:
        cleaned_full_name = data.full_name.strip()

        if not cleaned_full_name:
            raise AuthError(400, "Full name cannot be empty.")

        raw_id = user_id[2:] if user_id.startswith("u_") else user_id
        try:
            db_user_id = int(raw_id)
        except ValueError:
            raise AuthError(400, "Invalid user_id.")

        conn = self.get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [user_name] FROM [User] WHERE [id] = ?",
                db_user_id,
            )
            user_row = cursor.fetchone()
            if not user_row:
                raise AuthError(404, "User not found.")

            cursor.execute(
                "UPDATE [User] SET [fullname] = ? WHERE [id] = ?",
                cleaned_full_name,
                db_user_id,
            )
            conn.commit()

            return create_member_response(
                user_id=user_row.id,
                username=user_row.user_name,
                full_name=cleaned_full_name,
            )
        finally:
            conn.close()

    def reset_password(self, data: ResetPasswordRequest) -> ResetPasswordResponse:
        cleaned_username = data.username.strip()
        cleaned_new_password = data.new_password.strip()

        conn = self.get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [password], [user_name] FROM [User] WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?",
                cleaned_username,
            )
            user_row = cursor.fetchone()
            if not user_row or user_row[2] != cleaned_username:
                raise AuthError(404, "Account not found.")
            if verify_password(cleaned_new_password, user_row[1]):
                raise AuthError(400, "New password must be different from current password.")
            if len(cleaned_new_password) < 8:
                raise AuthError(400, "New password must be at least 8 characters long.")

            # Băm mật khẩu mới bằng bcrypt trước khi lưu
            hashed_new_pw = hash_password(cleaned_new_password)

            cursor.execute(
                "UPDATE [User] SET [password] = ? WHERE [id] = ?",
                hashed_new_pw,
                user_row[0],
            )
            conn.commit()

            return ResetPasswordResponse(
                message="Password reset successfully! You can now sign in with your new password."
            )
        finally:
            conn.close()

    def check_username_exist(self, username: str) -> bool:
        cleaned_username = username.strip()
        logger.info(f"Checking if username exists: {cleaned_username}")

        if not cleaned_username:
            raise AuthError(400, "Username cannot be empty.")

        conn = self.get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, user_name FROM [User] WHERE user_name COLLATE SQL_Latin1_General_CP1_CS_AS = ?",
                cleaned_username,
            )
            row = cursor.fetchone()
            exists = row is not None and row[1] == cleaned_username

            if not exists:
                raise AuthError(404, "Account not found.")
            return exists
        finally:
            conn.close()

    @staticmethod
    def _parse_user_id(user_id: int | str) -> int:
        if isinstance(user_id, int):
            return user_id
        raw_id = user_id[2:] if isinstance(user_id, str) and user_id.startswith("u_") else str(user_id)
        try:
            return int(raw_id)
        except ValueError as exc:
            raise AuthError(400, "Invalid user_id.") from exc

    def change_password(self, data: ChangePasswordRequest) -> AuthSuccessResponse:
        db_user_id = self._parse_user_id(data.user_id)
        cleaned_current = data.current_password.strip()
        cleaned_new = data.new_password.strip()

        conn = self.get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [password] FROM [User] WHERE [id] = ?",
                db_user_id,
            )
            user_row = cursor.fetchone()
            if not user_row:
                raise AuthError(404, "User not found.")
            if not verify_password(cleaned_current, user_row[1]):
                raise AuthError(401, "Current password is incorrect.")
            if cleaned_new == cleaned_current or verify_password(cleaned_new, user_row[1]):
                raise AuthError(400, "New password must be different from current password.")
            if len(cleaned_new) < 8:
                raise AuthError(400, "New password must be at least 8 characters long.")

            hashed_new = hash_password(cleaned_new)
            cursor.execute(
                "UPDATE [User] SET [password] = ? WHERE [id] = ?",
                hashed_new,
                db_user_id,
            )
            conn.commit()
            return AuthSuccessResponse(success=True)
        finally:
            conn.close()

    def delete_account(self, user_id: str, data: DeleteAccountRequest) -> AuthSuccessResponse:
        db_user_id = self._parse_user_id(user_id)
        cleaned_password = data.password.strip()

        conn = self.get_connection()
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [password] FROM [User] WHERE [id] = ?",
                db_user_id,
            )
            user_row = cursor.fetchone()
            if not user_row:
                raise AuthError(404, "User not found.")
            if not verify_password(cleaned_password, user_row[1]):
                raise AuthError(401, "Password is incorrect.")

            # Block deletion if user still has any tasks assigned (project or personal)
            cursor.execute(
                "SELECT COUNT(*) FROM [Task] WHERE [user_id] = ?",
                db_user_id,
            )
            if cursor.fetchone()[0] > 0:
                raise AuthError(
                    409,
                    "Cannot delete account while tasks are still assigned to this user.",
                )

            # Deep-clean dependent records referencing this user
            cursor.execute("DELETE FROM [Notification_User] WHERE [user_id] = ?", db_user_id)
            cursor.execute("DELETE FROM [Project_Member] WHERE [user_id] = ?", db_user_id)
            cursor.execute("DELETE FROM [Temp_Discord_Server] WHERE [user_id] = ?", db_user_id)
            cursor.execute(
                "UPDATE [Temp_Extracted_Task] SET [user_id] = NULL WHERE [user_id] = ?",
                db_user_id,
            )
            cursor.execute("DELETE FROM [User] WHERE [id] = ?", db_user_id)
            conn.commit()
            return AuthSuccessResponse(success=True)
        except AuthError:
            conn.rollback()
            raise
        except Exception as exc:
            conn.rollback()
            logger.exception("Error deleting user account")
            raise AuthError(500, "Unable to delete user account.") from exc
        finally:
            conn.close()
