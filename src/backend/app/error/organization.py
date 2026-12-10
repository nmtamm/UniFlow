class OrganizationError(Exception):
    """Organization failure with a safe client-facing status and message"""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
