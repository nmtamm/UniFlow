"""Translate Gemini responses into safe, actionable outcomes."""

from dataclasses import dataclass
from enum import Enum
from math import ceil
import os

from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from .gemini import GeminiService


class Failure(str, Enum):
    QUOTA = "quota"
    CREDENTIAL = "credential"
    MODEL = "model"
    TEMPORARY = "temporary"
    INVALID_OUTPUT = "invalid_output"
    REQUEST = "request"


@dataclass(frozen=True)
class Attempt:
    value: object = None
    failure: Failure | None = None
    retry_seconds: int | None = None


def classify(exc: errors.APIError) -> Attempt:
    payload = getattr(exc, "details", None)
    if isinstance(payload, dict):
        error = payload.get("error", payload)
        details = error.get("details", []) if isinstance(error, dict) else []
    else:
        details = payload or []
    details = [item for item in details if isinstance(item, dict)]
    reasons = {item.get("reason") for item in details}
    if exc.code == 429:
        seconds = None
        response = getattr(exc, "response", None)
        retry_after = getattr(response, "headers", {}).get("retry-after", "")
        if str(retry_after).isdigit():
            seconds = max(1, min(int(retry_after), 86400))
        for detail in details:
            delay = detail.get("retryDelay")
            if isinstance(delay, str) and delay.endswith("s"):
                try:
                    seconds = max(1, min(ceil(float(delay[:-1])), 86400))
                except (ValueError, OverflowError):
                    continue
        return Attempt(failure=Failure.QUOTA, retry_seconds=seconds)
    if exc.code == 401 or reasons.intersection({
        "API_KEY_INVALID", "API_KEY_EXPIRED", "API_KEY_SERVICE_BLOCKED",
        "API_KEY_HTTP_REFERRER_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED",
    }):
        return Attempt(failure=Failure.CREDENTIAL)
    if exc.code == 404:
        return Attempt(failure=Failure.MODEL)
    if exc.code == 408 or (exc.code is not None and exc.code >= 500):
        return Attempt(failure=Failure.TEMPORARY)
    return Attempt(failure=Failure.REQUEST)


class GeminiProvider:
    @staticmethod
    def _client(key: str):
        base_url = (os.getenv("GEMINI_API_BASE_URL") or "").strip() or None
        http_options_kwargs: dict = {
            "timeout": 25000,
            "retry_options": types.HttpRetryOptions(attempts=1),
        }
        if base_url:
            http_options_kwargs["base_url"] = base_url
        return genai.Client(
            api_key=key,
            vertexai=False,
            http_options=types.HttpOptions(**http_options_kwargs),
        )

    def validate(self, key: str) -> Attempt:
        try:
            with self._client(key) as client:
                client.models.list(config={"page_size": 1})
            return Attempt(value=True)
        except errors.APIError as exc:
            verdict = classify(exc)
            if verdict.failure == Failure.CREDENTIAL or exc.code == 403:
                return Attempt(failure=Failure.CREDENTIAL)
            return verdict
        except Exception:
            return Attempt(failure=Failure.TEMPORARY)

    def generate(self, key, model, operation, messages, purposes, sprints) -> Attempt:
        try:
            with self._client(key) as client:
                if operation == "performance_review":
                    return Attempt(value=messages.generate(client, model))
                service = GeminiService([model], strict=True)
                if operation == "summary":
                    value = service.summarize(client, messages, None)
                elif operation == "sprint":
                    value = service.sprint_propose(client, sprints, messages)
                elif operation == "purpose":
                    value = service.purpose_propose(client, purposes, messages)
                elif operation == "extract":
                    value = service.extract_task(client, purposes, sprints, messages)
                    if value is not None and value.tasks and value.no_task_reason is not None:
                        return Attempt(failure=Failure.INVALID_OUTPUT)
                else:
                    return Attempt(failure=Failure.REQUEST)
            if value is None:
                return Attempt(failure=Failure.INVALID_OUTPUT)
            return Attempt(value=value)
        except errors.APIError as exc:
            return classify(exc)
        except (ValidationError, ValueError):
            return Attempt(failure=Failure.INVALID_OUTPUT)
        except Exception:
            return Attempt(failure=Failure.TEMPORARY)
