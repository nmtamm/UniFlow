import asyncio
import logging

from datetime import datetime, timedelta, timezone
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from ...utils.config import GEMINI_API_KEYS
from google import genai

logger = logging.getLogger(__name__)

from .dispatcher import handle_project_event
from .service import ProjectService
from ..reminders.service import ReminderService
from ...schemas.project import Project, AutoServiceStatus
from ...discord_bot.commands.messaging import send_message
from ..summaries.service import SummaryService


class ProjectScheduler:

    def __init__(self):
        self.scheduler = AsyncIOScheduler(timezone="UTC")

    def start(self):
        self.scheduler.start()
        logger.info("Project scheduler started.")

    def update_project(self, project: Project):

        project_id = project.id

        # Update reminder
        self._update_job(
            job_id=f"reminder_{project_id}",
            enabled=bool(project.reminder_interval_minutes),
            interval=project.reminder_interval_minutes,
            latest_time=project.latest_reminder_time,
            callback=self.send_reminder,
        )

        # Update automatic summarization
        self._update_job(
            job_id=f"summary_{project_id}",
            enabled=project.auto_summary_enabled,
            interval=project.auto_summary_interval_minutes,
            latest_time=project.latest_summarization_time,
            callback=self.auto_summarize,
        )

        # Update automatic extraction
        self._update_job(
            job_id=f"extract_{project_id}",
            enabled=project.auto_extract_enabled,
            interval=project.auto_extract_interval_minutes,
            latest_time=project.latest_extraction_time,
            callback=self.auto_extract,
        )

    def _update_job(self, job_id, enabled, interval, latest_time, callback):

        # Remove existing job
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)

        if not enabled or not interval:
            return

        # Calculate next execution time
        if latest_time is None:
            next_run = datetime.now(timezone.utc)
        else:
            if isinstance(latest_time, str):
                latest_time = datetime.fromisoformat(latest_time)

            if latest_time.tzinfo is None:
                # Convert str to datetime if latest_time is a string
                latest_time = latest_time.replace(tzinfo=timezone.utc)

            next_run = latest_time + timedelta(minutes=interval)

        # Register new job
        project_id = int(job_id.split("_")[-1])

        self.scheduler.add_job(
            callback,
            trigger="interval",
            minutes=interval,
            args=[project_id],
            id=job_id,
            next_run_time=next_run,
            replace_existing=True,
            coalesce=True,
            max_instances=1,
        )

        logger.info(
            "Scheduled job %s for project %s. Next run: %s",
            job_id,
            project_id,
            next_run,
        )

    def remove_project(self, project_id):

        for job_name in ("reminder", "summary", "extract"):

            job_id = f"{job_name}_{project_id}"

            if self.scheduler.get_job(job_id):
                self.scheduler.remove_job(job_id)

        logger.info("Removed all jobs for project %s", project_id)

    async def _get_project(self, project_id) -> Project | None:

        return await asyncio.to_thread(ProjectService().get_project, project_id)

    async def send_reminder(self, project_id):

        project = await self._get_project(project_id)

        if project is None:
            self.remove_project(project_id)
            return

        if not project.reminder_interval_minutes:
            return

        # Implement your reminder logic here
        logger.info("Sending reminder for project %s", project_id)

        # Step 1: Get all project members
        project_members = ProjectService().get_project_members(project_id)
        for member in project_members:
            user_id = member["user_id"]

            # Step 2: Get role for the user in this project
            role = ProjectService().get_role(user_id, project_id)

            # Step 2: Get pending reminders for the user in this project
            if role.lower() == "manager":
                reminders = ReminderService().list_pending(user_id, project_id, "team")
            else:
                reminders = ReminderService().list_pending(
                    user_id, project_id
                )  # Use default audience for members

            # Step 3: Form the reminder message
            # Convert due date to dd/mm/yyyy format
            contents = []
            for reminder in reminders:
                due_date_str = (
                    reminder.task.due_date.strftime("%d/%m/%Y")
                    if reminder.task.due_date
                    else "No due date"
                )
                contents.append(
                    f"[{due_date_str}][{reminder.task.status}] Task {reminder.task.id}: {reminder.task.title}\nDescription: {reminder.task.description}"
                )

            # Step 4: Send the reminder message to the user
            if contents:
                if project.platform == "Discord":
                    content = ""
                    for c in contents:
                        if len(content) + len(c) + 2 > 2000:
                            # Send the current content and start a new one
                            messages = [
                                content[i : i + 2000]
                                for i in range(0, len(content), 2000)
                            ]
                            for message in messages:
                                messaging_account_id = member["messaging_account_id"]
                                username = member["username"]
                                server_id = project.server_id
                                user_id = member["user_id"]
                                private_channel_id = member["private_channel_id"]
                                await send_message(
                                    server_id=server_id,
                                    messaging_account_id=messaging_account_id,
                                    username=username,
                                    message=message,
                                    user_id=user_id,
                                    project_id=project_id,
                                    private_channel_id=private_channel_id,
                                )
                            content = c + "\n\n"
                        else:
                            content += c + "\n\n"

        # Update latest reminder time in the database
        ProjectService().update_latest_reminder_time(project.server_id)

    async def auto_summarize(self, project_id):

        if not ProjectService().llm_call_enabled(project_id):
            logger.info(
                "Automatic summarization skipped for project %s due to LLM call restrictions.",
                project_id,
            )
            return

        project = await self._get_project(project_id)

        if project is None or not project.auto_summary_enabled:
            return

        # Call your summarization service here
        logger.info("Starting automatic summarization: %s", project_id)

        # Update the project summarization status to "processing"
        ProjectService().update_project_summarization_status(
            project_id, AutoServiceStatus.PROCESSING
        )
        try:
            for index, api_key in enumerate(GEMINI_API_KEYS):
                result = await SummaryService().summarize(
                    genai.Client(api_key=api_key), project_id
                )
                if result:
                    break
            # Update the project summarization status to "completed"
            ProjectService().update_project_summarization_status(
                project_id, AutoServiceStatus.COMPLETED
            )

        except Exception as exc:
            logger.error(
                "Automatic summarization failed for project %s: %s",
                project_id,
                str(exc),
            )
            ProjectService().update_project_summarization_status(
                project_id, AutoServiceStatus.FAILED
            )
            return

    async def auto_extract(self, project_id):

        if not ProjectService().llm_call_enabled(project_id):
            logger.info(
                "Automatic extraction skipped for project %s due to LLM call restrictions.",
                project_id,
            )
            return

        project = await self._get_project(project_id)

        if project is None or not project.auto_extract_enabled:
            return

        # Call your extraction service here
        logger.info("Starting automatic extraction: %s", project_id)

    def shutdown(self):
        if self.scheduler.running:
            self.scheduler.shutdown(wait=False)
