class ProjectError(Exception):
    """Project failure with a safe client-facing status and message"""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ProjectSettingsError(Exception):
    """A project-settings failure with a safe HTTP status and response details."""

    def __init__(
        self,
        status_code: int,
        detail: str,
        *,
        code: str | None = None,
    ):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.code = code
