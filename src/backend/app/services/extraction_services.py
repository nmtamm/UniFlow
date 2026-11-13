"""REST integration boundary; ingestion, inference, and fact validation live elsewhere."""

from typing import Optional, Protocol, Union

from pydantic import ValidationError

from ..schemas.extraction import ExtractionRequest, ExtractionResponse


class ExtractionError(Exception):
    """An integration failure with a client-safe HTTP message."""

    def __init__(self, status_code: int, detail: str, retry_after: Optional[int] = None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.retry_after = retry_after


class ExtractionBackend(Protocol):
    def extract(self, channel_id: str) -> Union[ExtractionResponse, dict]:
        """Return reviewed-for-validity candidates for the channel's project.

        The integration resolves the project, verifies trusted manager access,
        loads the last_fetched_at window/roster/purposes, and runs the extraction
        pipeline with its fact validator. It must neither save candidates as
        tasks nor advance last_fetched_at before manager review is submitted.
        Raise ExtractionError for known failures.
        """
        ...


class ExtractionService:
    def __init__(self, backend: Optional[ExtractionBackend] = None):
        self.backend = backend

    def extract(self, request: ExtractionRequest) -> ExtractionResponse:
        if self.backend is None:
            raise ExtractionError(503, "Task extraction service is not connected.")
        result = self.backend.extract(request.channel_id)
        try:
            return ExtractionResponse.model_validate(result)
        except ValidationError as exc:
            # Invalid model/integration output is an upstream failure, not an
            # HTTP 422 blaming the caller, and must not expose the raw output.
            raise ExtractionError(502, "Task extraction service returned an invalid result.") from exc
