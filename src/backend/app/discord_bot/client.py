import discord
from discord.ext import commands
import asyncio
import os
import logging

logger = logging.getLogger(__name__)
intents = discord.Intents.default()
intents.guilds = True
intents.members = True
client = commands.Bot(command_prefix="!", intents=intents)
