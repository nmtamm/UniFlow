import urllib.parse
import webbrowser
from dotenv import load_dotenv
import os

load_dotenv()

# Define your configuration
API_ENDPOINT = "https://discord.com/oauth2/authorize"
CLIENT_ID = os.getenv("CLIENT_ID")

permissions = 0x400 | 0x10000

# 1. Set up the query parameters
params = {
    "client_id": CLIENT_ID,
    "scope": "bot",
    "permissions": permissions,
}

# 2. Encode parameters into a URL string
url_params = urllib.parse.urlencode(params)
auth_url = f"{API_ENDPOINT}?{url_params}"

# 3. Open the link automatically in the user's default browser
print("Opening the login page in your browser...")
webbrowser.open(auth_url)
