import os
from dotenv import load_dotenv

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
