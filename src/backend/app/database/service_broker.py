"""Receive SQL Server Service Broker messages on a dedicated worker thread."""

import asyncio
import json
import logging
from contextlib import closing, suppress
from threading import Event
from typing import Callable, Coroutine

import pyodbc

from .database_connection import CONNECTION_STRING

logger = logging.getLogger(__name__)
_QUEUES = {
    "ProjectScheduler",
    "SummaryStatus",
    "ExtractionStatus",
    "Notification",
    "Task",
    "PerformanceReviewScheduler",
}
_INITIAL_DELAY = 2
_MAX_DELAY = 60


def _receive(connection, sql, queue, loop, handler, batch):
    with closing(connection.cursor()) as cursor:
        cursor.execute(sql)
        message = cursor.fetchone()
    if message is None:
        return  # A WAITFOR timeout also confirms that the connection works.

    kind = message.message_type_name
    if kind == f"//UniFlow/{queue}":
        try:
            payload = json.loads(bytes(message.message_body).decode("utf-16-le"))
            events = [payload] if batch else payload
            for event in events:
                asyncio.run_coroutine_threadsafe(handler(event), loop).result()
        except Exception:
            # The queue read succeeded. A bad payload or downstream failure
            # does not invalidate this worker's SQL connection.
            logger.exception("%s Service Broker message handler failed", queue)
            connection.rollback()
            return
    elif kind.endswith(("/EndDialog", "/Error")):
        if kind.endswith("/Error"):
            logger.error("%s Service Broker error: %s", queue, message.message_body)
        with closing(connection.cursor()) as cursor:
            cursor.execute(
                "DECLARE @handle uniqueidentifier = ?; END CONVERSATION @handle;",
                (str(message.conversation_handle),),
            )
    connection.commit()


def run_broker_worker(
    loop: asyncio.AbstractEventLoop,
    stop_event: Event,
    queue: str,
    handler: Callable[..., Coroutine],
    *,
    batch: bool = False,
) -> None:
    """Reuse healthy connections and discard failed ones before an interruptible retry."""
    if queue not in _QUEUES:
        raise ValueError(f"Unknown Service Broker queue: {queue}")
    sql = f"""
        WAITFOR (
            RECEIVE TOP (1) conversation_handle, message_type_name, message_body
            FROM dbo.UniFlow{queue}Queue
        ), TIMEOUT 5000;
    """
    connection = None
    delay = _INITIAL_DELAY
    failures = 0
    try:
        while not stop_event.is_set():
            try:
                if connection is None:
                    # Bound login time and keep driver errors for the retry log.
                    connection = pyodbc.connect(CONNECTION_STRING, autocommit=True, timeout=5)
                    if connection is None:
                        raise ConnectionError("SQL Server connection unavailable")
                    # Allow the five-second WAITFOR, but bound a stalled network read.
                    connection.timeout = 10
                _receive(connection, sql, queue, loop, handler, batch)
            except Exception as exc:
                if connection is not None:
                    # Even rollback and close may fail on a severed ODBC connection.
                    with suppress(Exception):
                        connection.rollback()
                    with suppress(Exception):
                        connection.close()
                    connection = None
                failures += 1
                if failures == 1:
                    logger.exception("%s listener failed, reconnecting in %ds", queue, delay)
                elif delay < _MAX_DELAY or failures % 10 == 0:
                    logger.warning("%s retry failed (%s), reconnecting in %ds", queue, exc, delay)
                if stop_event.wait(delay):
                    break
                delay = min(delay * 2, _MAX_DELAY)
            else:
                if failures:
                    logger.info("%s listener recovered after %d failures", queue, failures)
                failures = 0
                delay = _INITIAL_DELAY
    finally:
        if connection is not None:
            with suppress(Exception):
                connection.close()
