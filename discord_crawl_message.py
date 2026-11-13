import discord
import os
import json
from dotenv import load_dotenv

load_dotenv()

intents = discord.Intents.default()
intents.message_content = True

client = discord.Client(intents=intents)


@client.event
async def on_ready():
    print(f"Logged in as {client.user}")

    channels = []
    for channel in client.get_all_channels():
        print(f"Channel: {channel.name}, ID: {channel.id}")

    for index, channel in enumerate(client.get_all_channels()):
        channels.append({"index": index, "channel": channel.name, "id": channel.id})

    while True:
        print("Available channels:")
        for ch in channels:
            print(f"{ch['index']}: {ch['channel']} (ID: {ch['id']})")

        selected_index = input(
            "Enter the index of the channel to fetch messages from (or 'exit' to quit): "
        )

        if selected_index.lower() == "exit":
            break

        try:
            selected_index = int(selected_index)
            if 0 <= selected_index < len(channels):
                CHANNEL_ID = channels[selected_index]["id"]
                print(
                    f"Selected channel: {channels[selected_index]['channel']} (ID: {CHANNEL_ID})"
                )
                break
            else:
                print("Invalid index. Please try again.")
        except ValueError:
            print("Please enter a valid number.")
    if CHANNEL_ID is None:
        print("No channel selected. Exiting.")
        await client.close()
        return

    channel = client.get_channel(CHANNEL_ID)

    if channel is None:
        print("Channel not found or not cached.")
        await client.close()
        return

    messages_data = []

    try:
        async for message in channel.history(limit=None, oldest_first=True):
            messages_data.append(
                {
                    "id": str(message.id),
                    "author": str(message.author),
                    "author_id": str(message.author.id),
                    "content": message.content,
                    "timestamp": message.created_at.isoformat(),
                    "attachments": [
                        attachment.url for attachment in message.attachments
                    ],
                    "reply_to": (
                        str(message.reference.message_id)
                        if message.reference and message.reference.message_id
                        else None
                    ),
                }
            )

        with open("messages.json", "w", encoding="utf-8") as f:
            json.dump(messages_data, f, ensure_ascii=False, indent=2)

        print(f"Saved {len(messages_data)} messages.")

    except discord.Forbidden:
        print("The bot does not have permission to read this channel.")

    except discord.HTTPException as e:
        print(f"Discord API error: {e}")

    await client.close()


client.run(os.getenv("DISCORD_BOT_TOKEN"))
