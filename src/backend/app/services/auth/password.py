"""Password policy: preserve spaces, normalize NFC, respect bcrypt's byte limit."""

import unicodedata

MIN_CODE_POINTS = 15
MAX_UTF8_BYTES = 72


def normalize_password(value: str) -> str:
    return unicodedata.normalize("NFC", value)


def password_error(value: str, *, new: bool = True) -> str | None:
    password = normalize_password(value)
    if not password:
        return "Password cannot be empty."
    if any(unicodedata.category(char) in {"Cc", "Cs", "Zl", "Zp"} for char in password):
        return "Password cannot contain control characters, tabs or line breaks."
    if len(password.encode("utf-8")) > MAX_UTF8_BYTES:
        return "Password must not exceed 72 UTF-8 bytes."
    if new and len(password) < MIN_CODE_POINTS:
        return "Password must be at least 15 characters long."
    return None
