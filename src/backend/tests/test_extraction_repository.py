import unittest
from unittest.mock import Mock, call

from app.schemas.task import ExtractedTaskResponse
from app.services.extraction.repository import ExtractionRepository


class ExtractionRepositoryTests(unittest.TestCase):
    def setUp(self):
        self.connection = Mock()
        self.connection.cursor.return_value.rowcount = 1
        self.repository = ExtractionRepository(
            connection_factory=lambda: self.connection
        )

    def test_edit_extracted_task_updates_and_commits(self):
        task = ExtractedTaskResponse(
            id=7,
            title="Updated task",
            description="Updated description",
            user_id=3,
            due_date="2026-04-20",
            purpose_id=None,
            sprint_id=None,
        )

        self.assertTrue(self.repository.edit_extracted_task(task))

        cursor = self.connection.cursor.return_value
        self.assertIn("UPDATE [Temp_Extracted_Task]", cursor.execute.call_args.args[0])
        self.connection.commit.assert_called_once_with()
        self.connection.close.assert_called_once_with()

    def test_edit_extracted_task_rolls_back_before_closing_on_error(self):
        self.connection.cursor.return_value.execute.side_effect = RuntimeError(
            "database failure"
        )
        task = ExtractedTaskResponse(
            id=7,
            title="Updated task",
            description="Updated description",
            user_id=3,
            due_date="2026-04-20",
            purpose_id=None,
            sprint_id=None,
        )

        with self.assertLogs("app.services.extraction.repository", level="ERROR"):
            self.assertFalse(self.repository.edit_extracted_task(task))

        calls = self.connection.mock_calls
        self.assertLess(calls.index(call.rollback()), calls.index(call.close()))


if __name__ == "__main__":
    unittest.main()
