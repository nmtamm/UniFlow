"""Service Broker listener for Performance Review deadline scheduling."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

from ...database.service_broker import run_broker_worker
from .scheduler import PerformanceReviewScheduler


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
    run_broker_worker(
        loop,
        stop_event,
        "PerformanceReviewScheduler",
        lambda events: handle_performance_review_scheduler_event(events, pr_scheduler),
        batch=True,
    )
