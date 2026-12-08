"""Attachment rules shared by the extraction read and edit paths.

An extraction candidate keeps its attachments in ``Temp_Extracted_Task_Resource`` as a
plain list of strings, and the edit route *replaces* that whole list with what the client
sends — there are no resource ids to patch by. A manual task does not have that problem:
its resources are added and removed one id at a time, so the value stored for an uploaded
file (a Backblaze object key, not a URL) is never sent back by a client.

That difference is why these helpers exist. A candidate's uploaded file is stored as its
object key, exactly as a manual task's is, but it has to be *shown* as a presigned URL —
and the next save then sends that presigned URL back. Writing it down as-is would replace
the stable key with a URL that expires in a week, so an incoming presigned URL is mapped
back onto its key before anything is written.

That mapping reads the key out of the URL's own path rather than comparing it against what
the candidate has stored, which is why the edit path needs no database read of its own: the
key is already in the URL we handed out, and its shape is fixed by ``object_key_for`` in
the storage backend.

Every function here is pure: the Backblaze calls arrive as callables, so the rules can be
tested without boto3, pyodbc or a database.
"""

import re
from typing import Callable, Iterable
from urllib.parse import parse_qs, unquote, urlparse

# Re-exported: uploading a file is the same rule for a candidate and for a saved task, so it
# lives beside the storage backend. Kept importable from here because this is where the
# extraction paths read their attachment rules from.
from ..storage.uploads import upload_attachments

__all__ = [
    "display_attachment",
    "is_web_link",
    "merge_attachments",
    "restore_attachment_key",
    "upload_attachments",
]

WEB_SCHEMES = ("http://", "https://")

#: The shape ``BackblazeStorageBackend.object_key_for`` gives every key it mints: the
#: ``tasks/`` prefix, a uuid4 hex, an underscore, then the file's name.
KEY_IN_PATH = re.compile(r"(tasks/[0-9a-f]{32}_.*)\Z")

#: Query parameters only a presigned URL carries. Requiring one keeps an ordinary link that
#: merely happens to mention ``tasks/`` from being mistaken for a key.
SIGNATURE_PARAMS = ("X-Amz-Signature", "X-Amz-Algorithm")


def is_web_link(value: str) -> bool:
    """True for a link the client can open as-is; False for a stored object key."""
    return value.startswith(WEB_SCHEMES)


def display_attachment(value: str, presign: Callable[[str], str]) -> str:
    """A value as the client should see it: a web link unchanged, a key presigned.

    A failure to sign is not worth failing the whole list over — the raw key is returned
    and the rest of the candidate still loads.
    """
    if not value or is_web_link(value):
        return value
    try:
        return presign(value)
    except Exception:  # noqa: BLE001 - a broken signer must not hide the candidate
        return value


def restore_attachment_key(value: str) -> str:
    """Map a presigned URL back onto the object key it was signed for.

    Only a URL that carries a signature *and* a key-shaped path segment is treated as one
    of ours; everything else is a link the person pasted and is kept exactly as it is. The
    bucket may appear in the path (``/bucket/tasks/…``) or in the host
    (``bucket.s3.…/tasks/…``), so the match is anchored on the key, not on the bucket.
    """
    if not value or not is_web_link(value):
        return value
    try:
        parsed = urlparse(value)
        query = parse_qs(parsed.query)
    except ValueError:
        return value
    if not any(name in query for name in SIGNATURE_PARAMS):
        return value
    found = KEY_IN_PATH.search(unquote(parsed.path))
    return found.group(1) if found else value


def merge_attachments(links: Iterable[str], uploaded: Iterable[str]) -> list[str]:
    """The candidate's final list: the links it keeps, then the files just uploaded.

    Blanks are dropped and duplicates collapse, so saving twice cannot double a link.
    """
    merged: list[str] = []
    for value in [*(links or []), *(uploaded or [])]:
        cleaned = (value or "").strip()
        if cleaned and cleaned not in merged:
            merged.append(cleaned)
    return merged
