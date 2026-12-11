"""Service Broker listener for Performance Review deadline scheduling."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from ...database.database_connection import get_db_connection
from .scheduler import PerformanceReviewScheduler

logger = logging.getLogger(__name__)


def _parse_utc_deadline(raw_deadline: Any) -> datetime | None:
    """Parse an ISO8601 deadline string or datetime into a UTC-aware datetime."""
    if raw_deadline is None:
        return None
    if isinstance(raw_deadline, datetime):
        parsed = raw_deadline
    elif isinstance(raw_deadline, str):
        normalized = raw_deadline.strip()
        if not normalized:
            return None
        if normalized.endswith("Z"):
            normalized = normalized[:-1] + "+00:00"
        parsed = datetime.fromisoformat(normalized)
    else:
        return None

    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


async def handle_performance_review_scheduler_event(
    events: list[dict[str, Any]],
    pr_scheduler: PerformanceReviewScheduler,
) -> None:
    """Sync PerformanceReviewScheduler jobs from Service Broker cycle change events."""
    for event in events:
        cycle_id = event.get("cycle_id")
        if not cycle_id:
            continue

        cycle_key = str(cycle_id)
        operation = str(event.get("operation") or "").upper()
        status = str(event.get("status") or "")

        if operation == "DELETE" or status != "peer_reviewing":
            pr_scheduler.cancel_cycle_deadline(cycle_key)
            continue

        deadline = _parse_utc_deadline(event.get("deadline"))
        if deadline is not None:
            pr_scheduler.schedule_cycle_deadline(cycle_key, deadline)


def performance_review_scheduler_worker(
    loop: asyncio.AbstractEventLoop,
    stop_event,
    pr_scheduler: PerformanceReviewScheduler,
) -> None:
    """Dedicated Service Broker worker for Performance Review cycle scheduling."""
    connection = get_db_connection()

    try:
        while not stop_event.is_set():
            try:
                cursor = connection.cursor()
                cursor.execute(
                    """
                    WAITFOR
                    (
                        RECEIVE TOP (1)
                            conversation_handle,
                            message_type_name,
                            message_body
                        FROM dbo.UniFlowPerformanceReviewSchedulerQueue
                    ), TIMEOUT 5000;
                    """
                )
                message = cursor.fetchone()
                cursor.close()

                if message is None:
                    continue

                conversation_handle = message.conversation_handle
                message_type = message.message_type_name

                if message_type == "//UniFlow/PerformanceReviewScheduler":
                    payload = json.loads(
                        bytes(message.message_body).decode("utf-16-le")
                    )
                    future = asyncio.run_coroutine_threadsafe(
                        handle_performance_review_scheduler_event(
                            payload, pr_scheduler
                        ),
                        loop,
                    )
                    future.result()

                elif message_type.endswith("/EndDialog"):
                    cursor = connection.cursor()
                    cursor.execute(
                        "END CONVERSATION CAST(? AS UNIQUEIDENTIFIER)",
                        (str(conversation_handle),),
                    )
                    cursor.close()

                elif message_type.endswith("/Error"):
                    logger.error(
                        "Performance Review Service Broker error: %s",
                        message.message_body,
                    )
                    cursor = connection.cursor()
                    cursor.execute(
                        "END CONVERSATION CAST(? AS UNIQUEIDENTIFIER)",
                        (str(conversation_handle),),
                    )
                    cursor.close()

                connection.commit()

            except Exception:
                connection.rollback()
                logger.exception(
                    "Error processing Performance Review Service Broker event"
                )
                stop_event.wait(2)
    finally:
        connection.close()
        logger.info("Performance Review Service Broker worker stopped.")
