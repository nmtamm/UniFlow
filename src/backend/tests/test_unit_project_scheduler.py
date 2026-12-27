"""Unit tests for ProjectScheduler job management, reminders, and auto AI routines."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import HTTPException

from app.schemas.project import AutoServiceStatus, Project
from app.services.projects.repository import ProjectSettingsError
from app.services.projects.scheduler import ProjectScheduler


def _sample_project(**overrides) -> Project:
    fields = dict(
        id=1,
        name="UniFlow",
        server_id="srv-1",
        platform="Discord",
        auto_summary_interval_minutes=60,
        auto_extract_interval_minutes=30,
        llm_cooldown_minutes=30,
        reminder_interval_minutes=60,
        auto_summary_enabled=True,
        auto_extract_enabled=True,
        extraction_status=AutoServiceStatus.IDLE,
        summarization_status=AutoServiceStatus.IDLE,
        max_messages_per_llm_run=20,
    )
    fields.update(overrides)
    return Project(**fields)


def _make_scheduler() -> ProjectScheduler:
    sched = ProjectScheduler()
    sched.scheduler = MagicMock()
    sched.scheduler.get_job.return_value = None
    sched.scheduler.running = True
    sched.project_runs = MagicMock()
    sched.project_runs.now.return_value = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
    return sched


class ProjectSchedulerUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_run_ai_job_executes_due_and_handles_errors(self):
        sched = _make_scheduler()
        sched.ai_settings[1] = (True,)
        now = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
        later = now + timedelta(minutes=30)

        # Due job runs then reschedules next due job
        sched.project_runs.due_jobs = AsyncMock(side_effect=[[(now, "summary")], [(later, "extract")]])
        sched.project_runs.run = AsyncMock()
        await sched._run_ai_job(1)
        sched.project_runs.run.assert_awaited_once_with(1, "summary")
        sched.scheduler.add_job.assert_called()

        # Non-due job reschedules without running
        sched.project_runs.run.reset_mock()
        sched.project_runs.due_jobs = AsyncMock(return_value=[(later, "summary")])
        await sched._run_ai_job(1)
        sched.project_runs.run.assert_not_awaited()

        # ProjectSettingsError 404 removes project
        sched.project_runs.due_jobs = AsyncMock(side_effect=ProjectSettingsError(404, "missing"))
        with patch.object(sched, "remove_project") as rm:
            await sched._run_ai_job(1)
            rm.assert_called_once_with(1)

        # ProjectSettingsError 503 reschedules +30s
        sched.project_runs.due_jobs = AsyncMock(side_effect=ProjectSettingsError(503, "busy"))
        with patch.object(sched, "_schedule_ai") as sch:
            await sched._run_ai_job(1)
            sch.assert_called_once()

        # Generic Exception logs warning and reschedules +30s
        sched.project_runs.due_jobs = AsyncMock(side_effect=RuntimeError("boom"))
        with patch.object(sched, "_schedule_ai") as sch:
            await sched._run_ai_job(1)
            sch.assert_called_once()

    def test_update_job_variants_and_shutdown(self):
        sched = _make_scheduler()
        cb = MagicMock()

        # Removes existing job and exits when disabled
        sched.scheduler.get_job.return_value = object()
        sched._update_job("reminder_1", False, 30, None, cb)
        sched.scheduler.remove_job.assert_called_once_with("reminder_1")
        sched.scheduler.add_job.assert_not_called()

        # Handles string naive timestamp
        sched.scheduler.get_job.return_value = None
        sched._update_job("reminder_1", True, 15, "2026-12-26T10:00:00", cb)
        sched.scheduler.add_job.assert_called_once()

        # Handles tz-aware datetime
        sched._update_job("reminder_2", True, 15, datetime(2026, 12, 26, 10, 0, tzinfo=timezone.utc), cb)
        self.assertEqual(sched.scheduler.add_job.call_count, 2)

        # Handles None latest_time
        sched._update_job("reminder_3", True, 15, None, cb)
        self.assertEqual(sched.scheduler.add_job.call_count, 3)

        # Shutdown only when running
        sched.shutdown()
        sched.scheduler.shutdown.assert_called_once_with(wait=False)
        sched.scheduler.reset_mock()
        sched.scheduler.running = False
        sched.shutdown()
        sched.scheduler.shutdown.assert_not_called()

    async def test_get_project_delegates_to_project_service(self):
        sched = _make_scheduler()
        proj_svc = MagicMock()
        proj_svc.get_project = AsyncMock(return_value=_sample_project())
        with patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc):
            res = await sched._get_project(1)
        self.assertEqual(res.id, 1)

    async def test_send_reminder_branches(self):
        sched = _make_scheduler()

        # Missing project removes jobs
        with (
            patch.object(sched, "_get_project", new=AsyncMock(return_value=None)),
            patch.object(sched, "remove_project") as rm,
        ):
            await sched.send_reminder(1)
            rm.assert_called_once_with(1)

        # Falsy interval skips
        with patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project(reminder_interval_minutes=0))):
            await sched.send_reminder(1)

        # Manager (long chunked message > 2000 chars) + Member (empty reminders)
        long_desc = "X" * 1100
        long_rem_1 = SimpleNamespace(
            task=SimpleNamespace(id=1, title="T1", description=long_desc, status="to-do", due_date=datetime(2026, 12, 30))
        )
        long_rem_2 = SimpleNamespace(
            task=SimpleNamespace(id=2, title="T2", description=long_desc, status="on-going", due_date=None)
        )
        proj_svc = MagicMock()
        proj_svc.get_project_members = AsyncMock(
            return_value=[
                {"user_id": 10, "messaging_account_id": "d1", "username": "mgr", "private_channel_id": "c1"},
                {"user_id": 20, "messaging_account_id": "d2", "username": "mem", "private_channel_id": "c2"},
            ]
        )
        proj_svc.get_role = AsyncMock(side_effect=["Manager", "Member"])
        proj_svc.update_latest_reminder_time = AsyncMock()

        rem_svc = MagicMock()
        rem_svc.list_pending = AsyncMock(side_effect=[[long_rem_1, long_rem_2], []])
        msg_svc = MagicMock()
        msg_svc.notify_task_assigned = AsyncMock()

        with (
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.ReminderService", return_value=rem_svc),
            patch("app.services.projects.scheduler.MessagingService", return_value=msg_svc),
            patch("app.services.projects.scheduler.reminder_sse_manager.publish", new=AsyncMock()) as pub,
        ):
            await sched.send_reminder(1)
            self.assertEqual(msg_svc.notify_task_assigned.await_count, 2)  # chunk + final flush
            self.assertEqual(pub.await_count, 2)
            proj_svc.update_latest_reminder_time.assert_awaited_once_with("srv-1")

        # Exception is logged and re-raised
        proj_svc.get_project_members = AsyncMock(side_effect=RuntimeError("db down"))
        with (
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
        ):
            with self.assertRaises(RuntimeError):
                await sched.send_reminder(1)

    async def test_auto_summarize_branches(self):
        sched = _make_scheduler()
        proj_svc = MagicMock()
        sum_svc = MagicMock()

        # LLM disabled skips
        proj_svc.llm_call_enabled = AsyncMock(return_value=False)
        with patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc):
            await sched.auto_summarize(1)

        # Disabled project skips
        proj_svc.llm_call_enabled = AsyncMock(return_value=True)
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project(auto_summary_enabled=False))),
        ):
            await sched.auto_summarize(1)

        # 503 retries second key and succeeds
        err_503 = SimpleNamespace(status_code=503, detail="overload")
        sum_svc.summarize = AsyncMock(side_effect=[_HttpLikeError(503, "overload"), ["ok"]])
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.SummaryService", return_value=sum_svc),
            patch("app.services.projects.scheduler.GEMINI_API_KEYS", ["k1", "k2"]),
            patch("app.services.projects.scheduler.genai.Client"),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
        ):
            await sched.auto_summarize(1)
            self.assertEqual(sum_svc.summarize.await_count, 2)

        # Non-503 raises HTTPException
        sum_svc.summarize = AsyncMock(side_effect=_HttpLikeError(400, "bad req"))
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.SummaryService", return_value=sum_svc),
            patch("app.services.projects.scheduler.GEMINI_API_KEYS", ["k1"]),
            patch("app.services.projects.scheduler.genai.Client"),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
        ):
            with self.assertRaises(HTTPException) as ctx:
                await sched.auto_summarize(1)
            self.assertEqual(ctx.exception.status_code, 400)

        # All keys return None -> updates status to FAILED
        sum_svc.summarize = AsyncMock(return_value=None)
        proj_svc.update_project_summarization_status = AsyncMock()
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.SummaryService", return_value=sum_svc),
            patch("app.services.projects.scheduler.GEMINI_API_KEYS", ["k1"]),
            patch("app.services.projects.scheduler.genai.Client"),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
        ):
            await sched.auto_summarize(1)
            proj_svc.update_project_summarization_status.assert_awaited_once_with(1, AutoServiceStatus.FAILED)
        self.assertIsNotNone(err_503)

    async def test_auto_extract_branches(self):
        sched = _make_scheduler()
        proj_svc = MagicMock()
        ext_svc = MagicMock()
        org_svc = MagicMock()
        org_svc.get_project_sprint_names = AsyncMock(return_value=["Sprint 1"])
        org_svc.get_project_purpose_descriptions = AsyncMock(return_value=["Core"])

        # LLM disabled skips
        proj_svc.llm_call_enabled = AsyncMock(return_value=False)
        with patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc):
            await sched.auto_extract(1)

        # Disabled project skips
        proj_svc.llm_call_enabled = AsyncMock(return_value=True)
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project(auto_extract_enabled=False))),
        ):
            await sched.auto_extract(1)

        # 503 retries second key and succeeds
        ext_svc.auto_extract_task = AsyncMock(side_effect=[_HttpLikeError(503, "overload"), ["task"]])
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.OrganizationService", return_value=org_svc),
            patch("app.services.projects.scheduler.ExtractionService", return_value=ext_svc),
            patch("app.services.projects.scheduler.GEMINI_API_KEYS", ["k1", "k2"]),
            patch("app.services.projects.scheduler.genai.Client"),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
        ):
            await sched.auto_extract(1)
            self.assertEqual(ext_svc.auto_extract_task.await_count, 2)

        # Non-503 raises HTTPException
        ext_svc.auto_extract_task = AsyncMock(side_effect=_HttpLikeError(422, "invalid"))
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.OrganizationService", return_value=org_svc),
            patch("app.services.projects.scheduler.ExtractionService", return_value=ext_svc),
            patch("app.services.projects.scheduler.GEMINI_API_KEYS", ["k1"]),
            patch("app.services.projects.scheduler.genai.Client"),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
        ):
            with self.assertRaises(HTTPException) as ctx:
                await sched.auto_extract(1)
            self.assertEqual(ctx.exception.status_code, 422)

        # All keys return None -> updates status to FAILED
        ext_svc.auto_extract_task = AsyncMock(return_value=None)
        proj_svc.update_project_extraction_status = AsyncMock()
        with (
            patch("app.services.projects.scheduler.ProjectService", return_value=proj_svc),
            patch("app.services.projects.scheduler.OrganizationService", return_value=org_svc),
            patch("app.services.projects.scheduler.ExtractionService", return_value=ext_svc),
            patch("app.services.projects.scheduler.GEMINI_API_KEYS", ["k1"]),
            patch("app.services.projects.scheduler.genai.Client"),
            patch.object(sched, "_get_project", new=AsyncMock(return_value=_sample_project())),
        ):
            await sched.auto_extract(1)
            proj_svc.update_project_extraction_status.assert_awaited_once_with(1, AutoServiceStatus.FAILED)


class _HttpLikeError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


if __name__ == "__main__":
    unittest.main()
