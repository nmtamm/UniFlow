"""APScheduler-based deadline transition scheduler for Performance Review cycles."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Optional

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from .repository import PerformanceReviewError, PerformanceReviewRepository

logger = logging.getLogger(__name__)


class PerformanceReviewScheduler:
    """Automatically transitions expired peer-reviewing cycles to manager_reviewing."""

    SWEEP_JOB_ID = "performance_review_advance_expired"

    def __init__(self, repository: Optional[PerformanceReviewRepository] = None):
        self.scheduler = AsyncIOScheduler(timezone="UTC")
        self.repository = repository or PerformanceReviewRepository()
        self._started = False

    def start(self, interval_minutes: int = 1) -> None:
        if self._started:
            return
        self.scheduler.start()
        self._started = True
        self.scheduler.add_job(
            self.advance_expired_cycles,
            trigger="interval",
            minutes=interval_minutes,
            id=self.SWEEP_JOB_ID,
            next_run_time=datetime.now(timezone.utc),
            replace_existing=True,
            coalesce=True,
            max_instances=1,
        )
        logger.info("Performance review scheduler started (interval=%sm).", interval_minutes)

    def shutdown(self) -> None:
        if not self._started:
            return
        self.scheduler.shutdown(wait=False)
        self._started = False
        logger.info("Performance review scheduler stopped.")

    def schedule_cycle_deadline(self, cycle_id: str, deadline: datetime) -> None:
        """Schedule an exact-minute transition check for a created or extended cycle."""
        if not self._started:
            return
        run_at = (
            deadline.replace(tzinfo=timezone.utc)
            if deadline.tzinfo is None
            else deadline.astimezone(timezone.utc)
        )
        job_id = f"pr_cycle_deadline_{cycle_id}"
        self.scheduler.add_job(
            self.advance_expired_cycles,
            trigger="date",
            run_date=run_at,
            id=job_id,
            replace_existing=True,
            misfire_grace_time=300,
        )
        logger.info("Scheduled deadline transition for cycle %s at %s.", cycle_id, run_at)

    def cancel_cycle_deadline(self, cycle_id: str) -> None:
        """Remove any pending deadline job for a deleted cycle."""
        if not self._started:
            return
        job_id = f"pr_cycle_deadline_{cycle_id}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
            logger.info("Cancelled deadline transition job for deleted cycle %s.", cycle_id)

    def _advance_sync(self) -> int:
        try:
            updated = self.repository.advance_expired_cycles()
            if updated > 0:
                logger.info(
                    "Auto-transitioned %d expired performance cycle(s) to manager_reviewing.",
                    updated,
                )
            return updated
        except PerformanceReviewError as exc:
            if exc.status_code == 503:
                logger.debug("Skipping performance review deadline sweep: %s", exc.detail)
                return 0
            logger.warning("Performance review deadline sweep error (%s): %s", exc.status_code, exc.detail)
            return 0
        except Exception:
            logger.exception("Unexpected error during performance review deadline sweep.")
            return 0

    async def advance_expired_cycles(self) -> int:
        return await asyncio.to_thread(self._advance_sync)


_active_scheduler: Optional[PerformanceReviewScheduler] = None


def set_performance_review_scheduler(
    scheduler: Optional[PerformanceReviewScheduler],
) -> None:
    global _active_scheduler
    _active_scheduler = scheduler


def get_performance_review_scheduler() -> Optional[PerformanceReviewScheduler]:
    return _active_scheduler
