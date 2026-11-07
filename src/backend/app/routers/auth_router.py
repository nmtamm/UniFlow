from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from typing import Optional

# =============================================================================
# KHỐI 1: SCHEMAS & DTOs (Data Transfer Objects)
# (Quy định cấu trúc dữ liệu gửi lên và trả về giữa Frontend & Backend)
# =============================================================================

class MemberResponse(BaseModel):
    """Thông tin hồ sơ User tinh gọn gửi về cho Client."""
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
# KHỐI 2: DOMAIN LOGIC & HELPER SERVICES
# (Nghiệp vụ tính toán dẫn xuất: sinh avatar, initials, bọc dữ liệu User)
# =============================================================================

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
    # TODO: Sau này cắm Adapter SQL Server vào đây:
    # conn = get_db_connection()
    # cursor = conn.cursor()
    # cursor.execute("SELECT id, username, password, fullname FROM Users WHERE username = ?", data.username)
    # user = cursor.fetchone()

    # Kiểm tra tài khoản mẫu để test kết nối Frontend - Backend
    if data.username == "minhtam_lead" and data.password == "demo-password":
        user_info = create_member_response(
            user_id="u_tam",
            username=data.username,
            full_name="Minh Tâm",
        )
        return LoginResponse(user=user_info)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Tên đăng nhập hoặc mật khẩu không chính xác!",
    )


@router.post("/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED)
def register(data: RegisterRequest):
    cleaned_name = data.name.strip()
    cleaned_full_name = data.full_name.strip()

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

    if len(data.password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu phải có độ dài ít nhất 8 ký tự!",
        )

    # TODO: Sau này cắm Adapter SQL Server vào đây:
    # conn = get_db_connection()
    # cursor = conn.cursor()
    # cursor.execute("SELECT id FROM Users WHERE username = ?", cleaned_name)
    # if cursor.fetchone():
    #     raise HTTPException(status_code=400, detail="Tài khoản này đã tồn tại!")
    # cursor.execute("INSERT INTO Users (username, password, fullname) VALUES (?, ?, ?)", ...)

    # Giả lập tạo tài khoản mới thành công
    new_user_id = f"u_{abs(hash(cleaned_name)) % 10000:04d}"
    new_user = create_member_response(
        user_id=new_user_id,
        username=cleaned_name,
        full_name=cleaned_full_name,
    )
    return RegisterResponse(user=new_user)


@router.put("/profile/{user_id}", response_model=MemberResponse)
def update_profile(user_id: str, data: UpdateProfileRequest):
    cleaned_full_name = data.full_name.strip()

    if not cleaned_full_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Họ và tên không được để trống!",
        )

    # TODO: Sau này cắm Adapter SQL Server vào đây:
    # conn = get_db_connection()
    # cursor = conn.cursor()
    # cursor.execute("UPDATE Users SET fullname = ? WHERE id = ?", cleaned_full_name, user_id)

    # Giả lập cập nhật và tính lại initials theo tên mới
    updated_user = create_member_response(
        user_id=user_id,
        username="minhtam_lead",  # Giữ nguyên username
        full_name=cleaned_full_name,
    )
    return updated_user


@router.post("/reset-password", response_model=ResetPasswordResponse)
def reset_password(data: ResetPasswordRequest):
    cleaned_username = data.username.strip()

    if not cleaned_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tên tài khoản không được để trống!",
        )

    if len(data.new_password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới phải có độ dài ít nhất 8 ký tự!",
        )

    # TODO: Sau này cắm Adapter SQL Server vào đây:
    # conn = get_db_connection()
    # cursor = conn.cursor()
    # cursor.execute("SELECT id FROM Users WHERE username = ?", cleaned_username)
    # if not cursor.fetchone():
    #     raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản này!")
    # cursor.execute("UPDATE Users SET password = ? WHERE username = ?", data.new_password, cleaned_username)

    return ResetPasswordResponse(
        message="Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới."
    )
