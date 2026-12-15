class AuthError(Exception):
    """Authentication failure with a safe client-facing status and message."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class AuthRepositoryUnavailable(Exception):
    """The auth repository could not obtain a database connection."""


class DuplicateUsernameError(Exception):
    """A username insert violated the database's unique constraint."""
