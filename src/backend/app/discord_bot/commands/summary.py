import discord
from discord.ext import commands
from ...discord_bot.client import client
from ...services.summaries.service import SummaryService
from ...services.projects.service import ProjectService
from typing import Optional
from datetime import datetime, timezone


@client.tree.command(name="summary", description="Get the summary of the project")
async def get_summary(interaction: discord.Interaction, summary_number: int):
    guild = interaction.guild
    user = interaction.user
    summary_service = SummaryService()
    project_service = ProjectService()

    # Get project id
    project_id = project_service.get_project_id(str(guild.id))

    # Get all summaries checkpoints
    checkpoints = summary_service.get_checkpoints(project_id)

    # Get the specific summary
    if summary_number < 1 or summary_number > len(checkpoints):
        await interaction.response.send_message(
            f"Invalid summary number. Please choose a number between 1 and {len(checkpoints)}."
        )
        return

    summary = checkpoints[summary_number - 1]

    # Convert timezone to local timezone and dd/mm/yyyy hh:mm:ss format
    local_time = summary.checkpoint.astimezone().strftime("%d/%m/%Y %H:%M:%S")

    await interaction.response.send_message(
        f"Summary {summary_number}: {local_time}\n{summary.summary}"
    )


@client.tree.command(name="summaries", description="Get all summaries of the project")
async def get_all_summaries(interaction: discord.Interaction):
    guild = interaction.guild
    user = interaction.user
    summary_service = SummaryService()
    project_service = ProjectService()

    # Get project id
    project_id = project_service.get_project_id(str(guild.id))

    # Get all summaries checkpoints
    checkpoints = summary_service.get_checkpoints(project_id)

    if not checkpoints:
        await interaction.response.send_message(
            "No summaries available for this project."
        )
        return

    response_message = "Summaries:\n"
    for i, summary in enumerate(checkpoints, start=1):
        local_time = summary.checkpoint.astimezone().strftime("%d/%m/%Y %H:%M:%S")
        response_message += f"{i}. {local_time}\n"

    await interaction.response.send_message(response_message)
