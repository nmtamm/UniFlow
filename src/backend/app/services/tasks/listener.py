import asyncio
import json
import logging
import threading
from ...database.database_connection import get_db_connection
from .dispatcher import handle_task_event

logger = logging.getLogger(__name__)


def task_worker(loop, stop_event):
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
                        FROM dbo.UniFlowTaskQueue
                    ), TIMEOUT 5000;
                """)

                task = cursor.fetchone()
                cursor.close()

                if task is None:
                    continue

                conversation_handle = task.conversation_handle
                message_type = task.message_type_name

                if message_type == "//UniFlow/Task":

                    payload = json.loads(bytes(task.message_body).decode("utf-16-le"))

                    # SQL FOR JSON PATH returns an array.
                    for event in payload:
                        future = asyncio.run_coroutine_threadsafe(
                            handle_task_event(event), loop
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

                    logger.error("Service Broker error: %s", task.message_body)

                    cursor = connection.cursor()
                    cursor.execute(
                        "END CONVERSATION CAST(? AS UNIQUEIDENTIFIER)",
                        (str(conversation_handle),),
                    )
                    cursor.close()

                connection.commit()

            except Exception:
                connection.rollback()

                logger.exception("Error processing Service Broker task")

                stop_event.wait(2)

    finally:
        connection.close()
        logger.info("Service Broker worker stopped.")
