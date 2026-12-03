import discord
from discord.ext import commands
from ...discord_bot.client import client
from ...services.tasks.repository import ManualTaskRepository
from ...services.tasks.service import ManualTaskService

task_service = ManualTaskService(backend=ManualTaskRepository())


@client.event
async def on_ready():
    await client.tree.sync()
    print(f"Logged in as {client.user}")


@client.tree.command(name="hello", description="Say hello to the bot")
async def hello(interaction: discord.Interaction):
    await interaction.response.send_message(f"Hello, {interaction.user.name}!")


@client.tree.command(name="tasks", description="Get all of your tasks in this project")
async def get_tasks(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user
    message = task_service.get_tasks(str(user.id), str(guild.id))
    await interaction.response.send_message(message)


@client.tree.command(
    name="pending_tasks", description="Get all of your pending tasks in this project"
)
async def get_pending_tasks(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user

    message = task_service.get_tasks(
        str(user.id), str(guild.id), status="pending-accept"
    )
    await interaction.response.send_message(message)


@client.tree.command(
    name="to_do_tasks", description="Get all your to-do tasks in this project"
)
async def get_todo_tasks(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user
    message = task_service.get_tasks(str(user.id), str(guild.id), status="to-do")
    await interaction.response.send_message(message)


@client.tree.command(
    name="done_tasks", description="Get all your done tasks in this project"
)
async def get_done_tasks(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user
    message = task_service.get_tasks(str(user.id), str(guild.id), status="done")
    await interaction.response.send_message(message)


@client.tree.command(
    name="in_progress_tasks",
    description="Get all your in progress tasks in this project",
)
async def get_in_progress_tasks(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user
    message = task_service.get_tasks(str(user.id), str(guild.id), status="on-going")
    await interaction.response.send_message(message)


@client.tree.command(
    name="in_review_task", description="Get all your in review tasks in this project"
)
async def get_in_review_tasks(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user
    message = task_service.get_tasks(str(user.id), str(guild.id), status="in-review")
    await interaction.response.send_message(message)
