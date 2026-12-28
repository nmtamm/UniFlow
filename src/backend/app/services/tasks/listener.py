from ...database.service_broker import run_broker_worker
from .dispatcher import handle_task_event


def task_worker(loop, stop_event):
    run_broker_worker(loop, stop_event, "Task", handle_task_event)
