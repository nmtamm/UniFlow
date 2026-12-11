from typing import Optional


class ExtractionError(Exception):
    """An integration failure with a client-safe HTTP message."""

    def __init__(
        self, status_code: int, detail: str, retry_after: Optional[int] = None
    ):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after
