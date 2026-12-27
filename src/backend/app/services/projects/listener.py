"""Project Service Broker workers."""

from ...database.service_broker import run_broker_worker
from .dispatcher import (
    handle_extraction_status_event,
    handle_project_event,
    handle_summarization_status_event,
)
from .scheduler import ProjectScheduler


def project_scheduler_worker(loop, stop_event, project_scheduler: ProjectScheduler):
    run_broker_worker(
        loop,
        stop_event,
        "ProjectScheduler",
        lambda events: handle_project_event(events, project_scheduler),
        batch=True,
    )


def summarization_status_worker(loop, stop_event):
    run_broker_worker(loop, stop_event, "SummaryStatus", handle_summarization_status_event)


def extraction_status_worker(loop, stop_event):
    run_broker_worker(loop, stop_event, "ExtractionStatus", handle_extraction_status_event)
