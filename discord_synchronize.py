import discord
import os
import json
from dotenv import load_dotenv

load_dotenv()

# Intents are required in Discord to read message content
intents = discord.Intents.default()
intents.message_content = True
intents.guilds = True

client = discord.Client(intents=intents)


@client.event
async def on_ready():
    print(f"Logged in as {client.user}! Bot is now running continuously...")


@client.event
async def on_message(message):
    # Ignore messages sent by the bot itself to prevent infinite loops
    if message.author == client.user:
        return

    # Build the record data structure
    record = {
        "guild_id": str(message.guild.id) if message.guild else None,
        "guild_name": message.guild.name if message.guild else "Direct Message",
        "channel_id": str(message.channel.id),
        "channel_name": getattr(message.channel, "name", "Unknown"),
        "message_id": str(message.id),
        "author": str(message.author),
        "author_id": str(message.author.id),
        "content": message.content,
        "timestamp": message.created_at.isoformat(),
        "attachments": [att.url for att in message.attachments],
    }

    # Load existing messages from file safely
    filename = "discord_messages.json"
    saved_messages = []
    if os.path.exists(filename):
        try:
            with open(filename, "r", encoding="utf-8") as f:
                saved_messages = json.load(f)
        except json.JSONDecodeError:
            saved_messages = []

    # Append new message and save back to JSON
    saved_messages.append(record)
    with open(filename, "w", encoding="utf-8") as f:
        json.dump(saved_messages, f, ensure_ascii=False, indent=2)

    print(
        f"Saved message from [{message.author}] in #{record['channel_name']}: {message.content}"
    )


# Start the bot (runs continuously until you press Ctrl + C)
client.run(os.getenv("DISCORD_BOT_TOKEN"))
