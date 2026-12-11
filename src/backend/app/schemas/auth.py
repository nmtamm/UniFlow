from typing import Optional
from pydantic import BaseModel


class MemberResponse(BaseModel):
    """Thông tin hồ sơ User gửi về cho Client."""

    id: int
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
    token: Optional[str] = None


class RegisterRequest(BaseModel):
    """Dữ liệu Client gửi lên để đăng ký tài khoản mới."""

    username: str
    password: str
    full_name: str


class RegisterResponse(BaseModel):
    """Kết quả trả về khi đăng ký thành công."""

    user: MemberResponse
    token: Optional[str] = None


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


class ChangePasswordRequest(BaseModel):
    """Request payload for changing password of a logged-in user."""

    user_id: int | str
    current_password: str
    new_password: str


class DeleteAccountRequest(BaseModel):
    """Request payload for deleting a user account."""

    password: str


class AuthSuccessResponse(BaseModel):
    """Generic success response for change-password and delete-account."""

    success: bool = True
