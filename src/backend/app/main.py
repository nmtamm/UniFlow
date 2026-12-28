# main.py
import uvicorn
import logging
import os
import asyncio
import threading

import pyodbc
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from contextlib import asynccontextmanager

# Load environment variables
load_dotenv()

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format="%(levelname)s | %(message)s")

# Import routers
from .routers import discord_router
from .routers import auth_router
from .routers import telegram_router
from .routers import summary_router
from .routers import task_router
from .routers import project_router
from .routers import project_ai_key_router
from .routers import organize_router
from .routers import reminder_router
from .routers import performance_review_router
from .routers import notification_router
from .routers import feedback_router

# Import Discord client
from .discord_bot.bot import start_discord_client, client

# Import Service Broker worker
from .services.notifications.listener import notification_worker
from .services.projects.scheduler import ProjectScheduler
from .services.ai.feature import project_byo_enabled
from .services.ai.key_crypto import KeyProtection
from .services.ai.run_repository import RunRepository
from .services.projects.listener import (
    project_scheduler_worker,
    summarization_status_worker,
    extraction_status_worker,
)
from .services.projects.service import ProjectService
from .services.performance_review.listener import (
    performance_review_scheduler_worker,
)
from .services.performance_review.scheduler import PerformanceReviewScheduler
from .services.tasks.sse_manager import task_sse_manager
from .services.tasks.listener import task_worker


@asynccontextmanager
async def lifespan(app: FastAPI):
    if project_byo_enabled():
        if not os.getenv("AUTH_SECRET"):
            raise RuntimeError("AUTH_SECRET is required for project AI key management.")
        KeyProtection()
        await asyncio.to_thread(RunRepository().verify_ready)

    # Verify project loading before starting any background tasks.
    projects = await ProjectService().get_all_projects()
    if projects is None:
        raise RuntimeError(
            "Could not load projects from SQL Server. Check the preceding database "
            "error, SERVER and DATABASE settings, and network connectivity."
        )

    logger.info("Starting Discord client...")

    discord_task = asyncio.create_task(start_discord_client())

    logger.info("Discord client is ready.")

    logger.info("Starting SQL Server notification listener...")

    loop = asyncio.get_running_loop()

    project_scheduler = ProjectScheduler()
    project_scheduler.start()

    pr_scheduler = PerformanceReviewScheduler()
    pr_scheduler.start()

    for project in projects:
        project_scheduler.update_project(project)

    # Start the notification worker
    notification_stop_event = threading.Event()

    notification_thread = threading.Thread(
        target=notification_worker,
        args=(loop, notification_stop_event),
        name="ServiceBrokerListener",
        daemon=True,
    )

    notification_thread.start()

    logger.info("SQL Server notification listener started.")

    # Start the summarization status worker
    summarization_status_stop_event = threading.Event()

    summarization_status_thread = threading.Thread(
        target=summarization_status_worker,
        args=(loop, summarization_status_stop_event),
        name="SummarizationStatusListener",
        daemon=True,
    )

    summarization_status_thread.start()

    logger.info("Summarization status listener started.")

    # Start the extraction status worker
    extraction_status_stop_event = threading.Event()

    extraction_status_thread = threading.Thread(
        target=extraction_status_worker,
        args=(loop, extraction_status_stop_event),
        name="ExtractionStatusListener",
        daemon=True,
    )

    extraction_status_thread.start()

    # Start the project scheduler worker
    project_stop_event = threading.Event()

    project_thread = threading.Thread(
        target=project_scheduler_worker,
        args=(loop, project_stop_event, project_scheduler),
        name="ProjectSchedulerListener",
        daemon=True,
    )

    project_thread.start()

    logger.info("Project scheduler listener started.")

    # Start the performance review scheduler worker
    pr_scheduler_stop_event = threading.Event()

    pr_scheduler_thread = threading.Thread(
        target=performance_review_scheduler_worker,
        args=(loop, pr_scheduler_stop_event, pr_scheduler),
        name="PerformanceReviewSchedulerListener",
        daemon=True,
    )

    pr_scheduler_thread.start()

    logger.info("Performance review scheduler listener started.")

    # Start the task SSE manager
    task_stop_event = threading.Event()

    task_thread = threading.Thread(
        target=task_worker,
        args=(loop, task_stop_event),
        name="TaskSSEManager",
        daemon=True,
    )

    task_thread.start()

    logger.info("Task SSE manager started.")

    # Application running
    yield

    # Shutdown background services
    logger.info("Stopping SQL Server notification listener...")

    notification_stop_event.set()
    project_stop_event.set()
    pr_scheduler_stop_event.set()
    summarization_status_stop_event.set()
    extraction_status_stop_event.set()
    task_stop_event.set()

    await asyncio.to_thread(notification_thread.join, 10)
    await asyncio.to_thread(project_thread.join, 10)
    await asyncio.to_thread(pr_scheduler_thread.join, 10)
    await asyncio.to_thread(summarization_status_thread.join, 10)
    await asyncio.to_thread(extraction_status_thread.join, 10)
    await asyncio.to_thread(task_thread.join, 10)

    if notification_thread.is_alive():
        logger.warning(
            "SQL Server notification listener did not stop within 10 seconds."
        )

    if project_thread.is_alive():
        logger.warning("Project scheduler listener did not stop within 10 seconds.")

    if pr_scheduler_thread.is_alive():
        logger.warning(
            "Performance review scheduler listener did not stop within 10 seconds."
        )

    if summarization_status_thread.is_alive():
        logger.warning("Summarization status listener did not stop within 10 seconds.")

    if extraction_status_thread.is_alive():
        logger.warning("Extraction status listener did not stop within 10 seconds.")

    if task_thread.is_alive():
        logger.warning("Task SSE manager did not stop within 10 seconds.")

    # Stop the project scheduler
    logger.info("Stopping project scheduler...")
    project_scheduler.shutdown()

    logger.info("Stopping performance review scheduler...")
    pr_scheduler.shutdown()

    # Shutdown Discord client
    logger.info("Shutting down Discord client...")

    await client.close()

    try:
        await discord_task
    except asyncio.CancelledError:
        pass

    logger.info("Application shutdown complete.")


app = FastAPI(lifespan=lifespan, debug=True)


origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://192.168.10.107:5173/",
]


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(pyodbc.Error)
async def database_error(request: Request, exc: pyodbc.Error):
    # Left unhandled, a failure answers without CORS headers and browsers only report a
    # network error.
    logger.error(
        "Database error on %s %s", request.method, request.url.path, exc_info=exc
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "The server could not complete this request. Try again later."},
    )


# Include routers
app.include_router(discord_router.router, prefix="/api")
app.include_router(auth_router.router, prefix="/api")
app.include_router(telegram_router.router, prefix="/api")
app.include_router(summary_router.router, prefix="/api")
app.include_router(task_router.router, prefix="/api")
app.include_router(project_router.router, prefix="/api")
app.include_router(project_ai_key_router.router, prefix="/api")
app.include_router(organize_router.router, prefix="/api")
app.include_router(reminder_router.router, prefix="/api")
app.include_router(performance_review_router.router, prefix="/api")
app.include_router(notification_router.router, prefix="/api")
app.include_router(feedback_router.router, prefix="/api")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
