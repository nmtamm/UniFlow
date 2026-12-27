from ...database.service_broker import run_broker_worker
from .dispatcher import handle_notification_event


def notification_worker(loop, stop_event):
    run_broker_worker(loop, stop_event, "Notification", handle_notification_event)
