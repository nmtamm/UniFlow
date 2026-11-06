# CS300_Project

# Create an `.env` file
Follow the structure in `.env.sample` file

# Add Discord Bot to your channel:
```cmd
python discord_authentication.py
```

# Fetch all Discord message (even those sent before the bot is added)
```cmd
python discord_crawl_message.py
```

# Fetch Discord message continuously from all channels your bot is added
**Note that this only able to fetch message after the time the bot is added.**
```cmd
python discord_synchronize.py
```

# Add Telegram Bot to your channel
1. On Telegram Web, you have to send this [link](https://t.me/uniflow1_bot?startgroup=true) in a message
2. Click on the link to choose your channel

# Fetch Telegram message continuously from all channels your bot is added
**Note that this only able to fetch message after the time the bot is added.**
```cmd
python telegram_synchronize.py
```