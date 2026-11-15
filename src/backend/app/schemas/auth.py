from typing import Optional
from pydantic import BaseModel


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
