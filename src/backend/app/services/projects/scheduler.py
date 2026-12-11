import asyncio
import logging

from datetime import datetime, timedelta, timezone
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from google import genai
from fastapi import HTTPException

logger = logging.getLogger(__name__)

# Import necessary schemas
from ...schemas.project import Project, AutoServiceStatus

from .dispatcher import handle_project_event
from .service import ProjectService
from ..reminders.service import ReminderService
from ..messaging.service import MessagingService
from ..summaries.service import SummaryService
from ..extraction.service import ExtractionService
from ..organization.service import OrganizationService

# Import necessary SSE managers
from .see_manager import reminder_sse_manager

# Import necessary utilities
from ...utils.config import GEMINI_API_KEYS
from ..ai.feature import project_byo_enabled
from ..ai.project_runs import ProjectRuns

# Import necessary error classes
from ...error.project import ProjectSettingsError


class ProjectScheduler:

    def __init__(self):
        self.scheduler = AsyncIOScheduler(timezone="UTC")
        self.project_runs = ProjectRuns()
        self.ai_settings = {}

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

        if not project_byo_enabled():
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
            return

        if project.auto_summary_enabled or project.auto_extract_enabled:
            settings = (
                project.auto_summary_enabled,
                project.auto_extract_enabled,
                project.auto_summary_interval_minutes,
                project.auto_extract_interval_minutes,
                project.llm_cooldown_minutes,
                project.latest_summarization_time,
                project.latest_extraction_time,
            )
            if self.ai_settings.get(project_id) != settings:
                self.ai_settings[project_id] = settings
                self._schedule_ai(project_id, datetime.now(timezone.utc))
        else:
            self.ai_settings.pop(project_id, None)
            self._remove_job(f"ai_{project_id}")

    def _schedule_ai(self, project_id, due):
        if project_id in self.ai_settings and self.scheduler.running:
            self.scheduler.add_job(
                self._run_ai_job,
                trigger="date",
                args=[project_id],
                id=f"ai_{project_id}",
                run_date=due,
                replace_existing=True,
                misfire_grace_time=None,
            )

    def _remove_job(self, job_id):
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)

    async def _run_ai_job(self, project_id):
        try:
            jobs = await self.project_runs.due_jobs(project_id)
            if jobs and jobs[0][0] <= self.project_runs.now():
                await self.project_runs.run(project_id, jobs[0][1])
                jobs = await self.project_runs.due_jobs(project_id)
            if jobs:
                self._schedule_ai(project_id, jobs[0][0].replace(tzinfo=timezone.utc))
        except ProjectSettingsError as exc:
            if exc.status_code == 404:
                self.remove_project(project_id)
            else:
                self._schedule_ai(
                    project_id, datetime.now(timezone.utc) + timedelta(seconds=30)
                )
        except Exception as exc:
            logger.warning(
                "Unable to schedule project AI for %s: %s",
                project_id,
                type(exc).__name__,
            )
            self._schedule_ai(
                project_id, datetime.now(timezone.utc) + timedelta(seconds=30)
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

        self.ai_settings.pop(project_id, None)
        self._remove_job(f"reminder_{project_id}")
        self._remove_job(f"ai_{project_id}")
        self._remove_job(f"summary_{project_id}")
        self._remove_job(f"extract_{project_id}")

        logger.info("Removed all jobs for project %s", project_id)

    async def _get_project(self, project_id) -> Project | None:

        return await ProjectService().get_project(project_id)

    async def send_reminder(self, project_id):
        project = await self._get_project(project_id)

        if project is None:
            self.remove_project(project_id)
            return

        if not project.reminder_interval_minutes:
            return

        try:
            logger.info("Sending reminder for project %s", project_id)

            project_members = await ProjectService().get_project_members(project_id)
            for member in project_members:
                user_id = member["user_id"]
                role = await ProjectService().get_role(user_id, project_id)

                if role.lower() == "manager":
                    reminders = await ReminderService().list_pending(
                        user_id, project_id, "team"
                    )
                else:
                    reminders = await ReminderService().list_pending(
                        user_id, project_id
                    )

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

                if contents:
                    content = ""
                    for c in contents:
                        if len(content) + len(c) + 2 > 2000:
                            messages = [
                                content[i : i + 2000]
                                for i in range(0, len(content), 2000)
                            ]
                            for message in messages:
                                await MessagingService().notify_task_assigned(
                                    server_id=project.server_id,
                                    messaging_account_id=member["messaging_account_id"],
                                    username=member["username"],
                                    content=message,
                                    user_id=member["user_id"],
                                    project_id=project_id,
                                    private_channel_id=member["private_channel_id"],
                                    platform=project.platform,
                                )
                            content = c + "\n\n"
                        else:
                            content += c + "\n\n"

                    # Flush any remaining content that didn't exceed 2000 chars
                    if content.strip():
                        await MessagingService().notify_task_assigned(
                            server_id=project.server_id,
                            messaging_account_id=member["messaging_account_id"],
                            username=member["username"],
                            content=content.strip(),
                            user_id=member["user_id"],
                            project_id=project_id,
                            private_channel_id=member["private_channel_id"],
                            platform=project.platform,
                        )

                # Notify the frontend via SSE
                await reminder_sse_manager.publish(user_id=user_id)

            # Update the latest reminder time for the project
            await ProjectService().update_latest_reminder_time(project.server_id)

        except Exception:
            logger.exception("Failed to send reminder for project %s", project_id)
            raise

    async def auto_summarize(self, project_id):
        llm_enabled = await ProjectService().llm_call_enabled(project_id)
        if not llm_enabled:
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

        for index, api_key in enumerate(GEMINI_API_KEYS):
            try:
                result = await SummaryService().summarize(
                    genai.Client(api_key=api_key), project_id
                )
                if (
                    result is not None
                ):  # Prevent continuing summarization if the result is empty or None
                    return
            except Exception as exc:
                if exc.status_code == 503 and index < len(GEMINI_API_KEYS) - 1:
                    logger.warning(
                        "Gemini API key %d failed with 503, trying next key.", index + 1
                    )
                    continue
                raise HTTPException(exc.status_code, exc.detail) from exc

        # If all API keys fail, update the project summarization status to "failed"
        await ProjectService().update_project_summarization_status(
            project_id, AutoServiceStatus.FAILED
        )
        return

    async def auto_extract(self, project_id):
        llm_enabled = await ProjectService().llm_call_enabled(project_id)
        if not llm_enabled:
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

        sprints = await OrganizationService().get_project_sprint_names(project_id)
        purposes = await OrganizationService().get_project_purpose_descriptions(
            project_id
        )

        for index, api_key in enumerate(GEMINI_API_KEYS):
            try:
                result = await ExtractionService().auto_extract_task(
                    genai.Client(api_key=api_key),
                    project_id,
                    sprints=sprints,
                    purposes=purposes,
                )
                if (
                    result is not None
                ):  # Prevent continuing extraction if the result is empty or None
                    return
            except Exception as exc:
                if exc.status_code == 503 and index < len(GEMINI_API_KEYS) - 1:
                    logger.warning(
                        "Gemini API key %d failed with 503, trying next key.", index + 1
                    )
                    continue
                raise HTTPException(exc.status_code, exc.detail) from exc
        # If all API keys fail, update the project extraction status to "failed"
        await ProjectService().update_project_extraction_status(
            project_id, AutoServiceStatus.FAILED
        )
        return

    def shutdown(self):
        if self.scheduler.running:
            self.scheduler.shutdown(wait=False)
