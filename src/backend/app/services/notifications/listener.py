import asyncio
import json
import logging
import threading
from ...database.database_connection import get_db_connection
from .dispatcher import handle_notification_event

logger = logging.getLogger(__name__)


def notification_worker(loop, stop_event):
    """
    Dedicated Service Broker worker.

    The database connection is created, used, and closed
    inside this worker thread.
    """

    connection = get_db_connection()

    try:
        while not stop_event.is_set():
            try:
                cursor = connection.cursor()

                cursor.execute("""
                    WAITFOR
                    (
                        RECEIVE TOP (1)
                            conversation_handle,
                            message_type_name,
                            message_body
                        FROM dbo.UniFlowNotificationQueue
                    ), TIMEOUT 5000;
                """)

                notification = cursor.fetchone()
                cursor.close()

                if notification is None:
                    continue

                conversation_handle = notification.conversation_handle
                message_type = notification.message_type_name

                if message_type == "//UniFlow/Notification":

                    payload = json.loads(
                        bytes(notification.message_body).decode("utf-16-le")
                    )

                    # SQL FOR JSON PATH returns an array.
                    for event in payload:
                        future = asyncio.run_coroutine_threadsafe(
                            handle_notification_event(event), loop
                        )

                        # Wait until the async handler finishes.
                        future.result()

                elif message_type.endswith("/EndDialog"):

                    cursor = connection.cursor()
                    cursor.execute(
                        "END CONVERSATION CAST(? AS UNIQUEIDENTIFIER)",
                        (str(conversation_handle),),
                    )
                    cursor.close()

                elif message_type.endswith("/Error"):

                    logger.error("Service Broker error: %s", notification.message_body)

                    cursor = connection.cursor()
                    cursor.execute(
                        "END CONVERSATION CAST(? AS UNIQUEIDENTIFIER)",
                        (str(conversation_handle),),
                    )
                    cursor.close()

                connection.commit()

            except Exception:
                connection.rollback()

                logger.exception("Error processing Service Broker notification")

                stop_event.wait(2)

    finally:
        connection.close()
        logger.info("Service Broker worker stopped.")
