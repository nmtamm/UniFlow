"""Uploading attached files to storage, as a rule rather than as a call.

Both the manual task path and the extraction edit path take files from a multipart form and
have to turn them into stored object keys. The rules are the same on both — an unnamed part
is skipped, and a storage failure stops the save instead of quietly dropping the attachment
— so they live here once, beside the storage backend they are about, rather than in either
feature.

The storage call arrives as a callable, so this module stays free of boto3 and can be tested
with the standard library alone.
"""

from typing import Callable, Iterable, Optional

__all__ = ["upload_attachments"]


def upload_attachments(
    files: Optional[Iterable],
    upload: Callable[[object, str, Optional[str]], str],
    on_error: Callable[[str, Exception], Exception],
) -> list[str]:
    """Stream each uploaded file to storage and collect the object keys.

    A file without a name is skipped: a browser sends an empty part for a file input nobody
    touched. A storage failure is re-raised as whatever error type the caller builds, so the
    route it belongs to reports it with its own status code.
    """
    keys: list[str] = []
    for item in files or []:
        filename = getattr(item, "filename", None)
        if not filename:
            continue
        try:
            keys.append(
                upload(item.file, filename, getattr(item, "content_type", None))
            )
        except Exception as exc:  # noqa: BLE001 - re-raised as the caller's error type
            raise on_error(filename, exc) from exc
    return keys
