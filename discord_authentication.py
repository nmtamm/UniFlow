import urllib.parse
import webbrowser
import os
import requests
import uvicorn
import discord
from dotenv import load_dotenv
from fastapi import FastAPI, Request, HTTPException

load_dotenv()

app = FastAPI()

# Discord configuration
CLIENT_ID = os.getenv("CLIENT_ID")
CLIENT_SECRET = os.getenv("CLIENT_SECRET")

API_ENDPOINT = "https://discord.com/oauth2/authorize"
TOKEN_ENDPOINT = "https://discord.com/api/v10/oauth2/token"

REDIRECT_URL = "http://localhost:8000/callback"
APP_URL = "http://localhost:5173"  # Change this to your frontend URL


def get_authorization_url():
    params = {
        "client_id": CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URL,
        "scope": "identify guilds",
    }

    return API_ENDPOINT + "?" + urllib.parse.urlencode(params)


def get_servers(code: str):

    # STEP 1: Exchange authorization code for access token
    token_response = requests.post(
        TOKEN_ENDPOINT,
        data={
            "client_id": CLIENT_ID,
            "client_secret": CLIENT_SECRET,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": REDIRECT_URL,
        },
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        timeout=15,
    )

    if token_response.status_code != 200:
        raise Exception(f"Token exchange failed: {token_response.text}")

    access_token = token_response.json()["access_token"]

    # STEP 2: Get user's servers
    guild_response = requests.get(
        "https://discord.com/api/v10/users/@me/guilds",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=15,
    )

    if guild_response.status_code != 200:
        raise Exception(f"Guild request failed: {guild_response.text}")

    user_guilds = guild_response.json()

    # STEP 3: Filter manageable servers
    manageable_guilds = []

    for guild in user_guilds:

        permissions = int(guild.get("permissions", "0"))

        if guild.get("owner") or (permissions & 0x20):
            manageable_guilds.append({"id": guild["id"], "name": guild["name"]})

    return manageable_guilds


def add_bot_to_server(server_id: str):
    # Give the bot administrator permissions
    permissions = 0x08

    # Params
    params = {
        "client_id": CLIENT_ID,
        "scope": "bot",
        "permissions": permissions,
        "guild_id": server_id,
    }
    # 2. Encode parameters into a URL string
    url_params = urllib.parse.urlencode(params)
    auth_url = f"{API_ENDPOINT}?{url_params}"

    # 3. Open the link automatically in the user's default browser
    print("Opening the login page in your browser...")
    webbrowser.open(auth_url)


from fastapi.responses import HTMLResponse

intents = discord.Intents.default()
intents.guilds = True
intents.members = True

client = discord.Client(intents=intents)


async def get_server_members(code: str):

    guild = client.get_guild(int(code))
    if guild is None:
        raise Exception("Guild not found or not cached.")
    members = []
    async for member in guild.fetch_members(limit=None):
        is_uniflow = False

        for role in member.roles:
            if role.name == "UniFlow":
                is_uniflow = True
                break
        if is_uniflow:
            continue

        members.append(
            {
                "id": str(member.id),
                "name": member.name,
                "roles": [
                    role.name for role in member.roles if (role.name != "@everyone")
                ],
            }
        )
    return members


@app.get("/callback")
def callback(request: Request):

    code = request.query_params.get("code")

    if not code:
        return HTMLResponse("""
            <html>
                <body>
                    <h3>Authorization failed.</h3>
                    <script>
                        window.close();
                    </script>
                </body>
            </html>
        """)

    try:
        servers = get_servers(code)

        print("Manageable servers:", servers)

        return HTMLResponse(f"""
        <!DOCTYPE html>
        <html>
        <head>
            <title>Discord Authorized</title>
        </head>
        <body>
            <h3>Discord authorization successful!</h3>
            <p>Returning you to your application...</p>

            <script>
                window.location.replace("{APP_URL}");
            </script>
        </body>
        </html>
    """)

    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@client.event
async def on_ready():
    guild_id = "1558140993935777895"
    members = await get_server_members(guild_id)
    for member in members:
        print(
            f"Member: {member['name']}, ID: {member['id']}, Roles: {', '.join(member['roles'])}"
        )


client.run(os.getenv("DISCORD_BOT_TOKEN"))
