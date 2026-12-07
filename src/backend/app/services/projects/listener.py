import asyncio
import json
import logging

from ...database.database_connection import get_db_connection
from .dispatcher import handle_project_event
from .scheduler import ProjectScheduler
from .dispatcher import handle_summarization_status_event, handle_extraction_status_event

logger = logging.getLogger(__name__)


def project_scheduler_worker(loop, stop_event, project_scheduler: ProjectScheduler):
    """
    Dedicated Service Broker worker for project scheduling.

    Receives project configuration events and updates
    the ProjectScheduler accordingly.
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
                        FROM dbo.UniFlowProjectSchedulerQueue
                    ), TIMEOUT 5000;
                """)

                message = cursor.fetchone()
                cursor.close()

                if message is None:
                    continue

                conversation_handle = message.conversation_handle
                message_type = message.message_type_name

                if message_type == "//UniFlow/ProjectScheduler":

                    payload = json.loads(
                        bytes(message.message_body).decode("utf-16-le")
                    )

                    future = asyncio.run_coroutine_threadsafe(
                        handle_project_event(payload, project_scheduler), loop
                    )

                    # Wait until scheduler updates finish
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
                        "Project Service Broker error: %s", message.message_body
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

                logger.exception("Error processing project Service Broker event")

                stop_event.wait(2)

    finally:

        connection.close()

        logger.info("Project Service Broker worker stopped.")


def summarization_status_worker(loop, stop_event):
    """
    Dedicated Service Broker worker for summarization status events. Receives project summarization status events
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
                        FROM dbo.UniFlowSummaryStatusQueue
                    ), TIMEOUT 5000;
                """)

                message = cursor.fetchone()
                cursor.close()

                if message is None:
                    continue

                conversation_handle = message.conversation_handle
                message_type = message.message_type_name

                if message_type == "//UniFlow/SummaryStatus":

                    payload = json.loads(
                        bytes(message.message_body).decode("utf-16-le")
                    )

                    # SQL FOR JSON PATH returns an array.
                    for event in payload:
                        future = asyncio.run_coroutine_threadsafe(
                            handle_summarization_status_event(event), loop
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

                    logger.error(
                        "SummaryStatus Service Broker error: %s", message.message_body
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

                logger.exception("Error processing SummaryStatus Service Broker event")

                stop_event.wait(2)

    finally:

        connection.close()

        logger.info("SummaryStatus Service Broker worker stopped.")


def extraction_status_worker(loop, stop_event):
    """
    Dedicated Service Broker worker for extraction status events. Receives project extraction status events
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
                        FROM dbo.UniFlowExtractionStatusQueue
                    ), TIMEOUT 5000;
                """)

                message = cursor.fetchone()
                cursor.close()

                if message is None:
                    continue

                conversation_handle = message.conversation_handle
                message_type = message.message_type_name

                if message_type == "//UniFlow/ExtractionStatus":

                    payload = json.loads(
                        bytes(message.message_body).decode("utf-16-le")
                    )

                    # SQL FOR JSON PATH returns an array.
                    for event in payload:
                        future = asyncio.run_coroutine_threadsafe(
                            handle_extraction_status_event(event), loop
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

                    logger.error(
                        "ExtractionStatus Service Broker error: %s", message.message_body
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

                logger.exception("Error processing ExtractionStatus Service Broker event")

                stop_event.wait(2)

    finally:

        connection.close()

        logger.info("ExtractionStatus Service Broker worker stopped.")
