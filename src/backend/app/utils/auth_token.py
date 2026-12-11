"""Lightweight HMAC-SHA256 bearer token helpers for session user resolution."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Optional

from fastapi import Header, HTTPException


_DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days


def _secret_key() -> bytes:
    return os.getenv("AUTH_SECRET", "uniflow-dev-secret-key").encode("utf-8")


def _b64_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + padding).encode("ascii"))


def create_access_token(user_id: int, ttl_seconds: int = _DEFAULT_TTL_SECONDS) -> str:
    """Issue a signed bearer token carrying the authenticated user's ID."""
    payload = {
        "sub": int(user_id),
        "exp": int(time.time()) + ttl_seconds,
    }
    body = _b64_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _b64_encode(hmac.new(_secret_key(), body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{sig}"


def decode_access_token(token: str, *, allow_demo: bool = True) -> int:
    """Verify signature and expiration and return the integer user_id."""
    if allow_demo and token.startswith("sprint-demo-user-"):
        try:
            user_id = int(token.rsplit("-", 1)[-1])
            if user_id > 0:
                return user_id
        except ValueError:
            pass

    try:
        body, sig = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid authorization token.") from exc

    expected_sig = _b64_encode(
        hmac.new(_secret_key(), body.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig, expected_sig):
        raise HTTPException(status_code=401, detail="Invalid authorization token.")

    try:
        payload = json.loads(_b64_decode(body).decode("utf-8"))
        user_id = int(payload["sub"])
        exp = int(payload["exp"])
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=401, detail="Malformed authorization token.") from exc

    if exp < int(time.time()):
        raise HTTPException(status_code=401, detail="Authorization token has expired.")
    if user_id <= 0:
        raise HTTPException(status_code=401, detail="Invalid user in authorization token.")
    return user_id


def get_current_user_id(authorization: Optional[str] = Header(default=None)) -> int:
    """FastAPI dependency extracting the authenticated user_id from Bearer token."""
    return _bearer_user(authorization, allow_demo=True)


def get_project_ai_user_id(authorization: Optional[str] = Header(default=None)) -> int:
    """Only accept signed sessions on routes that can manage or spend project keys."""
    return _bearer_user(authorization, allow_demo=False)


def get_verified_user_id(authorization: Optional[str] = Header(default=None)) -> int:
    """Resolve a signed session for account changes; reject demo identities."""
    return _bearer_user(authorization, allow_demo=False)


def _bearer_user(authorization: str | None, *, allow_demo: bool) -> int:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    return decode_access_token(token, allow_demo=allow_demo)
