# main.py
import uvicorn
import logging
import asyncio

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from contextlib import asynccontextmanager

# Load environment variables
load_dotenv()
logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format="%(levelname)s | %(message)s")

# Import routers
from .routers import test_database_router
from .routers import discord_router
from .routers import database_router
from .routers import auth_router
from .routers import telegram_router
from .routers import summary_router
from .routers import extraction_router
from .routers import manual_task_router
from .routers import personal_task_router
from .routers import task_router
from .routers import project_router
from .routers import organize_router
from .routers import reminder_router
from .routers import performance_review_router

# Import services
from .discord_bot.bot import start_discord_client, client


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting Discord client...")
    discord_task = asyncio.create_task(start_discord_client())
    logger.info("Discord client is ready.")
    yield
    logger.info("Shutting down Discord client...")
    await client.close()
    try:
        await discord_task
    except asyncio.CancelledError:
        pass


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

# Include routers
app.include_router(test_database_router.router, prefix="/api")
app.include_router(discord_router.router, prefix="/api")
app.include_router(database_router.router, prefix="/api")
app.include_router(auth_router.router, prefix="/api")
app.include_router(telegram_router.router, prefix="/api")
app.include_router(summary_router.router, prefix="/api")
app.include_router(extraction_router.router, prefix="/api")
app.include_router(manual_task_router.router, prefix="/api")
app.include_router(personal_task_router.router, prefix="/api")
app.include_router(task_router.router, prefix="/api")
app.include_router(project_router.router, prefix="/api")
app.include_router(organize_router.router, prefix="/api")
app.include_router(reminder_router.router, prefix="/api")
app.include_router(performance_review_router.router, prefix="/api")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
