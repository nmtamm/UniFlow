"""Encryption and project-local duplicate detection for Gemini credentials."""

import hashlib
import hmac
import os
from dataclasses import dataclass

from cryptography.fernet import Fernet, InvalidToken


class KeyProtectionError(Exception):
    pass


@dataclass(frozen=True)
class ProtectedKey:
    ciphertext: bytes
    fingerprint: bytes
    hint: str


class KeyProtection:
    def __init__(self):
        try:
            self.cipher = Fernet(os.environ["PROJECT_AI_KEY_ENCRYPTION_KEY"].encode("ascii"))
            self.pepper = bytes.fromhex(os.environ["PROJECT_AI_KEY_HMAC_KEY"])
            if len(self.pepper) != 32:
                raise ValueError
        except (KeyError, ValueError):
            raise KeyProtectionError("Project AI key storage is unavailable.") from None

    def protect(self, project_id: int, key: str) -> ProtectedKey:
        value = key.encode("ascii")
        fingerprint = hmac.digest(
            self.pepper, f"{project_id}:".encode("ascii") + value, hashlib.sha256
        )
        return ProtectedKey(self.cipher.encrypt(value), fingerprint, f"{key[:4]}…{key[-4:]}")

    def reveal(self, ciphertext: bytes) -> str:
        try:
            return self.cipher.decrypt(bytes(ciphertext)).decode("ascii")
        except (InvalidToken, UnicodeError, TypeError):
            raise KeyProtectionError("A saved project AI key could not be read.") from None
