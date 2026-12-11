import os
from dotenv import load_dotenv
import logging

logger = logging.getLogger(__name__)

load_dotenv()

DISCORD_CLIENT_ID = os.getenv("DISCORD_CLIENT_ID")
DISCORD_CLIENT_SECRET = os.getenv("DISCORD_CLIENT_SECRET")
DISCORD_AUTHORIZE_ENDPOINT = "https://discord.com/oauth2/authorize"
DISCORD_TOKEN_ENDPOINT = "https://discord.com/api/v10/oauth2/token"
DISCORD_USER_GUILDS_ENDPOINT = "https://discord.com/api/v10/users/@me/guilds"
DISCORD_LOGIN_CALLBACK = "http://localhost:8000/api/discord/callback/login"
DISCORD_ADD_BOT_CALLBACK = "http://localhost:8000/api/discord/callback/addbot"
CALLBACK_URL = "http://localhost:5173/dashboard?discord_callback=success"
ADD_BOT_URL = "http://localhost:5173/dashboard?add_bot=success"
TELEGRAM_BOT_URL = "https://web.telegram.org/k/#?tgaddr=tg%3A%2F%2Fresolve%3Fdomain%3Duniflow1_bot%26startgroup%3D"
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TASK_EXTRACTION_INS_FILE_PATH = os.path.join(
    BASE_DIR, "instructions", "task_extraction.md"
)
SPRINT_PROPOSAL_INS_FILE_PATH = os.path.join(
    BASE_DIR, "instructions", "sprint_proposal.md"
)
PURPOSE_PROPOSAL_INS_FILE_PATH = os.path.join(
    BASE_DIR, "instructions", "purpose_proposal.md"
)

GEMINI_MODELS = [
    "gemini-4-argon",
    "gemini-4-hydrogen",
    "gemma-4-31b-it",
    "gemma-4-26b-a4b-it",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
]


# Get all GEMINI API KEYS from environment variables
GEMINI_API_KEYS = [
    os.getenv(f"GEMINI_API_KEY_{i}")
    for i in range(1, 11)
    if os.getenv(f"GEMINI_API_KEY_{i}")
]
if not GEMINI_API_KEYS and os.getenv("GEMINI_API_KEY"):
    GEMINI_API_KEYS.append(os.getenv("GEMINI_API_KEY"))

TELEGRAM_BOT_SERVER_URL = "http://telegramservercontainer:9000/api"
