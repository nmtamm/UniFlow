"""Use cases behind the project key REST API."""

import re

from .feature import project_byo_enabled
from .key_crypto import KeyProtection, KeyProtectionError
from .key_repository import ProjectKeyRepository
from .provider import Failure, GeminiProvider
from ..projects.repository import ProjectSettingsError

_KEY_PATTERN = re.compile(r"[A-Za-z0-9._-]{20,500}")


def normalize_key(value: str) -> str:
    if not isinstance(value, str) or not _KEY_PATTERN.fullmatch(value.strip()):
        raise ProjectSettingsError(422, "Enter a sendable Gemini key.", code="api_key_malformed")
    return value.strip()


class ProjectKeyService:
    def __init__(self, repository=None, provider=None):
        self.repository = repository if repository is not None else ProjectKeyRepository()
        self.provider = provider if provider is not None else GeminiProvider()

    @staticmethod
    def _require_storage():
        if not project_byo_enabled():
            raise ProjectSettingsError(503, "Project AI key storage is not enabled.")

    def list_keys(self, project_id, user_id):
        self._require_storage()
        return self.repository.list_keys(project_id, user_id)

    def _validate(self, key):
        result = self.provider.validate(key)
        if result.failure == Failure.CREDENTIAL:
            return False
        if result.failure in (Failure.TEMPORARY, Failure.QUOTA):
            raise ProjectSettingsError(503, "Google could not verify the key right now.", code="provider_unreachable")
        if result.failure or result.value is not True:
            raise ProjectSettingsError(502, "Google did not return a usable verification response.", code="provider_error")
        return True

    def validate(self, value):
        valid = self._validate(normalize_key(value))
        return {
            "valid": valid,
            "detail": "Google accepted this key." if valid else "Google did not accept this key.",
        }

    def add_key(self, project_id, user_id, value):
        self._require_storage()
        self.repository.require_manager(project_id, user_id)
        key = normalize_key(value)
        if not self._validate(key):
            raise ProjectSettingsError(502, "Google did not accept this key.", code="api_key_rejected")
        try:
            protected = KeyProtection().protect(project_id, key)
        except KeyProtectionError as exc:
            raise ProjectSettingsError(503, str(exc)) from None
        return self.repository.add_key(project_id, user_id, protected)

    def delete_key(self, project_id, user_id, key_id):
        self._require_storage()
        self.repository.delete_key(project_id, user_id, key_id)
