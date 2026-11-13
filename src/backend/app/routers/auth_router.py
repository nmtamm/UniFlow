from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from typing import Optional
import pyodbc
import bcrypt
from ..database.database_connection import get_db_connection
import logging

# =============================================================================
# KHỐI 1: SCHEMAS & DTOs (Data Transfer Objects)
# =============================================================================

logger = logging.getLogger(__name__)
class MemberResponse(BaseModel):
    """Thông tin hồ sơ User gửi về cho Client."""

    id: str
    name: str
    fullName: str
    initials: str
    avatarColor: str


class LoginRequest(BaseModel):
    """Dữ liệu Client gửi lên để đăng nhập."""

    username: str
    password: str


class LoginResponse(BaseModel):
    """Kết quả trả về khi đăng nhập thành công."""

    user: MemberResponse


class RegisterRequest(BaseModel):
    """Dữ liệu Client gửi lên để đăng ký tài khoản mới."""

    name: str
    password: str
    full_name: str


class RegisterResponse(BaseModel):
    """Kết quả trả về khi đăng ký thành công."""

    user: MemberResponse


class UpdateProfileRequest(BaseModel):
    """Dữ liệu Client gửi lên để cập nhật họ và tên."""

    full_name: str


class ResetPasswordRequest(BaseModel):
    """Dữ liệu Client gửi lên để đặt lại mật khẩu khi quên."""

    username: str
    new_password: str


class ResetPasswordResponse(BaseModel):
    """Kết quả phản hồi khi đặt lại mật khẩu thành công."""

    message: str


# =============================================================================
# KHỐI 2: DOMAIN LOGIC & HELPER SERVICES (Bcrypt Security & Formatting)
# =============================================================================


def hash_password(password: str) -> str:
    """Băm mật khẩu sử dụng bcrypt với salt ngẫu nhiên (12 rounds)."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_or_plain: str) -> bool:
    """
    Xác thực mật khẩu:
    - Nếu là chuỗi hash bcrypt (bắt đầu bằng $2b$ hoặc $2a$): dùng bcrypt.checkpw().
    - Nếu là plain text cũ (chưa migration): so sánh trực tiếp ==.
    """
    if hashed_or_plain.startswith(("$2a$", "$2b$", "$2y$")):
        try:
            return bcrypt.checkpw(
                plain_password.encode("utf-8"),
                hashed_or_plain.encode("utf-8"),
            )
        except Exception:
            return False
    # Hỗ trợ tài khoản mẫu chưa băm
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
    user_id: str, username: str, full_name: Optional[str] = None
) -> MemberResponse:
    """Hàm nghiệp vụ: Bọc thông tin thô từ DB thành MemberResponse hoàn chỉnh."""
    display_name = full_name if full_name else username
    return MemberResponse(
        id=user_id,
        name=username,
        fullName=display_name,
        initials=get_initials(display_name),
        avatarColor=generate_avatar_color(user_id or username),
    )


# =============================================================================
# KHỐI 3: ROUTER & CONTROLLER ENDPOINTS
# (Tiếp nhận HTTP request, điều phối nghiệp vụ và trả về response)
# =============================================================================

router = APIRouter(prefix="/auth", tags=["Auth"])


@router.post("/login", response_model=LoginResponse)
def login(data: LoginRequest):
    cleaned_username = data.username.strip()
    cleaned_password = data.password.strip()

    conn = get_db_connection()
    if not conn:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Không thể kết nối cơ sở dữ liệu!",
        )

    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT [id], [user_name], [password], [fullname] FROM [User] WHERE [user_name] = ?",
            cleaned_username,
        )
        user_row = cursor.fetchone()

        if not user_row:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Tài khoản không tồn tại!",
            )
        if not verify_password(cleaned_password, user_row.password):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Tên đăng nhập hoặc mật khẩu không chính xác!",
            )

        # Lazy upgrade: nếu mật khẩu cũ trong DB chưa phải dạng hash bcrypt, tự động băm và nâng cấp
        if not user_row.password.startswith(("$2a$", "$2b$", "$2y$")):
            new_hash = hash_password(cleaned_password)
            cursor.execute(
                "UPDATE [User] SET [password] = ? WHERE [id] = ?",
                new_hash,
                user_row.id,
            )

        user_info = create_member_response(
            user_id=f"u_{user_row.id}",
            username=user_row.user_name,
            full_name=user_row.fullname,
        )
        return LoginResponse(user=user_info)
    finally:
        conn.close()


@router.post(
    "/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED
)
def register(data: RegisterRequest):
    cleaned_name = data.name.strip()
    cleaned_full_name = data.full_name.strip()
    cleaned_password = data.password.strip()

    # Kiểm tra tính hợp lệ cơ bản
    if not cleaned_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tên tài khoản không được để trống!",
        )

    if not cleaned_full_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Họ và tên không được để trống!",
        )

    if len(cleaned_password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu phải có độ dài ít nhất 8 ký tự!",
        )

    conn = get_db_connection()
    if not conn:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Không thể kết nối cơ sở dữ liệu!",
        )

    try:
        cursor = conn.cursor()
        # Kiểm tra xem username đã tồn tại chưa
        cursor.execute("SELECT [id] FROM [User] WHERE [user_name] = ?", cleaned_name)
        if cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tài khoản này đã tồn tại!",
            )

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

        new_user = create_member_response(
            user_id=f"u_{new_id}",
            username=cleaned_name,
            full_name=cleaned_full_name,
        )
        return RegisterResponse(user=new_user)
    except pyodbc.IntegrityError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tài khoản này đã tồn tại!",
        )
    finally:
        conn.close()


@router.put("/profile/{user_id}", response_model=MemberResponse)
def update_profile(user_id: str, data: UpdateProfileRequest):
    cleaned_full_name = data.full_name.strip()

    if not cleaned_full_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Họ và tên không được để trống!",
        )

    raw_id = user_id[2:] if user_id.startswith("u_") else user_id
    try:
        db_user_id = int(raw_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="user_id không hợp lệ!",
        )

    conn = get_db_connection()
    if not conn:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Không thể kết nối cơ sở dữ liệu!",
        )

    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT [id], [user_name] FROM [User] WHERE [id] = ?",
            db_user_id,
        )
        user_row = cursor.fetchone()
        if not user_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy người dùng!",
            )

        cursor.execute(
            "UPDATE [User] SET [fullname] = ? WHERE [id] = ?",
            cleaned_full_name,
            db_user_id,
        )

        return create_member_response(
            user_id=f"u_{user_row.id}",
            username=user_row.user_name,
            full_name=cleaned_full_name,
        )
    finally:
        conn.close()


@router.post("/reset-password", response_model=ResetPasswordResponse)
def reset_password(data: ResetPasswordRequest):
    cleaned_username = data.username.strip()
    cleaned_new_password = data.new_password.strip()

    if len(cleaned_new_password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới phải có độ dài ít nhất 8 ký tự!",
        )

    conn = get_db_connection()
    if not conn:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Không thể kết nối cơ sở dữ liệu!",
        )

    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT [id] FROM [User] WHERE [user_name] = ?", cleaned_username
        )
        if not cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy tài khoản này!",
            )

        # Băm mật khẩu mới bằng bcrypt trước khi lưu
        hashed_new_pw = hash_password(cleaned_new_password)

        cursor.execute(
            "UPDATE [User] SET [password] = ? WHERE [user_name] = ?",
            hashed_new_pw,
            cleaned_username,
        )

        return ResetPasswordResponse(
            message="Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới."
        )
    finally:
        conn.close()

@router.get("/check-username")
def check_username_exist(username: str):
    cleaned_username = username.strip()

    logger.info(f"Checking if username exists: {cleaned_username}")

    if not cleaned_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tên tài khoản không được để trống!",
        )

    conn = get_db_connection()
    if not conn:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Không thể kết nối cơ sở dữ liệu!",
        )

    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id FROM [User] WHERE user_name = ?", cleaned_username
        )

        exists = cursor.fetchone() is not None

        if not exists:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy tài khoản này!",
            )
        return exists
    finally:
        conn.close()