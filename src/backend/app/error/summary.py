class SummaryError(Exception):
    def __init__(self, status_code, detail, retry_after=None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after
