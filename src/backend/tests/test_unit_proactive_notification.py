"""Unit tests for the proactive notification and reminder feature."""

import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.routers.reminder_router import router
from app.schemas.project import ProjectSettingsPatch
from app.services.reminders.service import (
    MEMBER_WINDOW,
    MANAGER_WINDOW,
    ReminderService,
)
from app.error.reminder import ReminderError
from app.utils.auth_token import get_current_user_id


USER_ID = 7
PROJECT_ID = 1


def task_row(task_id, status, title=None):
    return {
        "id": task_id,
        "title": title or f"{status} task",
        "description": "Work description",
        "status": status,
        "project_id": PROJECT_ID,
        "user_id": USER_ID,
        "assigned_time": "2026-12-01T00:00:00Z",
        "due_date": "2026-12-20T23:59:00+07:00",
        "parent_task_id": None,
    }


class ProactiveReminderServiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = Mock()
        self.db.projects.get_unread_project_ids.return_value = [PROJECT_ID]
        self.db.tasks.get_project_tasks_for_reminders.return_value = [
            task_row(1, "pending-accept"),
            task_row(2, "to-do"),
            task_row(3, "on-going"),
            task_row(4, "in-review"),
            task_row(5, "rework-requested"),
            task_row(6, "done"),
        ]
        self.db.projects.get_role.return_value = "Manager"
        self.service = ReminderService()
        self.service.database_services = self.db

    async def test_member_scope_only_returns_member_window(self):
        reminders = await self.service.list_pending(
            USER_ID, PROJECT_ID, scope="self"
        )
        statuses = {reminder.task.status for reminder in reminders}
        self.assertEqual(statuses, set(MEMBER_WINDOW))
        self.db.tasks.get_project_tasks_for_reminders.assert_called_once_with(
            PROJECT_ID
        )

    async def test_member_scope_excludes_tasks_assigned_to_other_users(self):
        self.db.tasks.get_project_tasks_for_reminders.return_value = [
            task_row(1, "to-do", "My task"),
            task_row(2, "to-do", "Other task") | {"user_id": 999},
        ]
        reminders = await self.service.list_pending(
            USER_ID, PROJECT_ID, scope="self"
        )
        self.assertEqual([reminder.task_id for reminder in reminders], [1])

    async def test_team_scope_only_returns_in_review_for_manager(self):
        reminders = await self.service.list_pending(
            USER_ID, PROJECT_ID, scope="team"
        )
        statuses = {reminder.task.status for reminder in reminders}
        self.assertEqual(statuses, set(MANAGER_WINDOW))
        self.db.projects.get_role.assert_called_once_with(USER_ID, PROJECT_ID)

    async def test_team_scope_rejects_non_manager(self):
        self.db.projects.get_role.return_value = "Member"
        with self.assertRaises(ReminderError) as exc:
            await self.service.list_pending(USER_ID, PROJECT_ID, scope="team")
        self.assertEqual(exc.exception.status_code, 403)
        self.db.tasks.get_project_tasks_for_reminders.assert_not_called()

    async def test_read_project_returns_empty_before_loading_tasks(self):
        self.db.projects.get_unread_project_ids.return_value = []
        reminders = await self.service.list_pending(
            USER_ID, PROJECT_ID, scope="self"
        )
        self.assertEqual(reminders, [])
        self.db.tasks.get_project_tasks_for_reminders.assert_not_called()

    async def test_mark_read_targets_the_user_and_project(self):
        await self.service.mark_read(USER_ID, PROJECT_ID)
        self.db.projects.mark_project_reminders_read.assert_called_once_with(
            user_id=USER_ID, project_id=PROJECT_ID
        )


class ProactiveReminderApiTests(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.service.list_pending = AsyncMock(return_value=[])
        self.app = FastAPI()
        self.app.dependency_overrides[get_current_user_id] = lambda: USER_ID
        self.app.include_router(router, prefix="/api")
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def test_project_id_is_required_and_scope_is_validated(self):
        with patch(
            "app.routers.reminder_router.ReminderService",
            return_value=self.service,
        ):
            missing = self.client.get(f"/api/{USER_ID}/reminders")
            invalid = self.client.get(
                f"/api/{USER_ID}/reminders",
                params={"project_id": PROJECT_ID, "scope": "unknown"},
            )
        self.assertEqual(missing.status_code, 422)
        self.assertEqual(invalid.status_code, 422)
        self.service.list_pending.assert_not_awaited()

    def test_team_scope_error_is_returned_as_403(self):
        self.service.list_pending.side_effect = ReminderError(
            403, "Only project managers can view team reminders."
        )
        with patch(
            "app.routers.reminder_router.ReminderService",
            return_value=self.service,
        ):
            response = self.client.get(
                f"/api/{USER_ID}/reminders",
                params={"project_id": PROJECT_ID, "scope": "team"},
            )
        self.assertEqual(response.status_code, 403)
        self.assertIn("managers", response.json()["detail"])


class ProactiveReminderBoundaryTests(unittest.TestCase):
    def test_reminder_interval_boundaries(self):
        for interval in (29, 0, -1, 2_147_483_648):
            with self.subTest(interval=interval):
                with self.assertRaises(ValidationError):
                    ProjectSettingsPatch(reminder_interval_minutes=interval)

        self.assertEqual(
            ProjectSettingsPatch(reminder_interval_minutes=30).reminder_interval_minutes,
            30,
        )
        self.assertEqual(
            ProjectSettingsPatch(
                reminder_interval_minutes=2_147_483_647
            ).reminder_interval_minutes,
            2_147_483_647,
        )


if __name__ == "__main__":
    unittest.main()
