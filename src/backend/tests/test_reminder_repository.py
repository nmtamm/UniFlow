import unittest
from datetime import datetime, timezone
from unittest.mock import Mock

from app.services.reminders.repository import ReminderRepository


class ReminderRepositoryTests(unittest.TestCase):
    def test_mark_project_reminders_read_updates_membership_rows(self):
        connection = Mock()
        cursor = connection.cursor.return_value
        repository = ReminderRepository(connection_factory=lambda: connection)

        repository.mark_project_reminders_read(user_id=5)

        cursor.execute.assert_called_once_with(
            "UPDATE [Project_Member] SET [is_read_remind] = ? WHERE [user_id] = ?",
            1,
            5,
        )
        connection.commit.assert_called_once()
        connection.close.assert_called_once()

    def test_sweep_due_project_reminders_updates_project_records(self):
        connection = Mock()
        connection.cursor.return_value.fetchall.return_value = [(9,)]
        repository = ReminderRepository(connection_factory=lambda: connection)

        due_projects = repository.sweep_due_project_reminders(
            user_id=5,
            invoked_at=datetime(2026, 12, 3, tzinfo=timezone.utc),
        )

        self.assertEqual(due_projects, [9])
        self.assertEqual(connection.cursor.return_value.execute.call_count, 3)
        connection.commit.assert_called_once()
        connection.close.assert_called_once()
