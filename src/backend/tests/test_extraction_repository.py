import unittest
from datetime import datetime
from unittest.mock import Mock, call

from app.schemas.task import ExtractedTask, ExtractedTaskResponse
from app.services.extraction.repository import ExtractionRepository


class ExtractionRepositoryTests(unittest.TestCase):
    def setUp(self):
        self.connection = Mock()
        self.connection.cursor.return_value.rowcount = 1
        self.repository = ExtractionRepository(
            connection_factory=lambda: self.connection
        )

    @staticmethod
    def _candidate(**overrides):
        fields = dict(
            id=7,
            title="Updated task",
            description="Updated description",
            user_id=3,
            due_date="2026-04-20",
            purpose_id=None,
            sprint_id=None,
        )
        fields.update(overrides)
        return ExtractedTaskResponse(**fields)

    @staticmethod
    def _statements(cursor):
        return [c.args[0] for c in cursor.execute.call_args_list if c.args]

    def test_edit_extracted_task_updates_and_commits(self):
        task = self._candidate()

        self.assertTrue(self.repository.edit_extracted_task(task))

        cursor = self.connection.cursor.return_value
        # Look through every statement, not just the last one: the edit now also replaces
        # the candidate's attachments, so the update is no longer the final execute.
        self.assertTrue(
            any(
                "UPDATE [Temp_Extracted_Task]" in sql
                for sql in self._statements(cursor)
            )
        )
        self.connection.commit.assert_called_once_with()
        self.connection.close.assert_called_once_with()

    def test_edit_extracted_task_replaces_attachments_in_the_same_commit(self):
        task = self._candidate(
            attachments=["https://example.com/a", "https://example.com/b"]
        )

        self.assertTrue(self.repository.edit_extracted_task(task))

        cursor = self.connection.cursor.return_value
        statements = self._statements(cursor)
        deletes = [
            i
            for i, sql in enumerate(statements)
            if "DELETE FROM Temp_Extracted_Task_Resource" in sql
        ]
        inserts = [
            i
            for i, sql in enumerate(statements)
            if "INSERT INTO Temp_Extracted_Task_Resource" in sql
        ]
        # The old list goes before the new one, or a link sent back unchanged would be
        # deleted after it was re-inserted.
        self.assertEqual(len(deletes), 1)
        self.assertEqual(len(inserts), 2)
        self.assertLess(deletes[0], inserts[0])
        inserted = [
            c.args[1]
            for c in cursor.execute.call_args_list
            if len(c.args) > 1
            and "INSERT INTO Temp_Extracted_Task_Resource" in c.args[0]
        ]
        self.assertEqual(
            inserted,
            [(7, "https://example.com/a"), (7, "https://example.com/b")],
        )
        # One commit: the fields and the attachments land together or not at all.
        self.connection.commit.assert_called_once_with()

    def test_edit_extracted_task_clears_attachments_when_given_an_empty_list(self):
        self.assertTrue(
            self.repository.edit_extracted_task(self._candidate(attachments=[]))
        )

        cursor = self.connection.cursor.return_value
        statements = self._statements(cursor)
        # An empty list is a real value — every link removed — so the delete is not skipped.
        self.assertTrue(
            any("DELETE FROM Temp_Extracted_Task_Resource" in sql for sql in statements)
        )
        self.assertFalse(
            any("INSERT INTO Temp_Extracted_Task_Resource" in sql for sql in statements)
        )

    def test_edit_extracted_task_leaves_attachments_alone_when_the_task_is_missing(self):
        self.connection.cursor.return_value.rowcount = 0

        self.assertFalse(
            self.repository.edit_extracted_task(
                self._candidate(attachments=["https://example.com/a"])
            )
        )

        statements = self._statements(self.connection.cursor.return_value)
        self.assertFalse(
            any("Temp_Extracted_Task_Resource" in sql for sql in statements)
        )
        self.connection.commit.assert_not_called()

    def test_edit_extracted_task_rolls_back_before_closing_on_error(self):
        self.connection.cursor.return_value.execute.side_effect = RuntimeError(
            "database failure"
        )
        task = self._candidate()

        with self.assertLogs("app.services.extraction.repository", level="ERROR"):
            self.assertFalse(self.repository.edit_extracted_task(task))

        calls = self.connection.mock_calls
        self.assertLess(calls.index(call.rollback()), calls.index(call.close()))

    def test_insert_candidate_converts_aware_due_date_to_naive_utc(self):
        cursor = Mock()
        cursor.fetchone.return_value = (12,)
        candidate = ExtractedTask(
            title="UTC task",
            description="Check timezone conversion",
            assigned_time="",
            due_date="2026-04-20T23:59:00+07:00",
            user_id="",
            sprint="",
            purpose="",
            attachments=[],
        )

        self.repository.insert_candidate(cursor, candidate, project_id=1)

        insert_args = cursor.execute.call_args.args
        self.assertIn("INSERT INTO Temp_Extracted_Task", insert_args[0])
        self.assertEqual(insert_args[1][4], datetime(2026, 4, 20, 16, 59))

    def test_edit_extracted_task_converts_aware_due_date_to_naive_utc(self):
        task = self._candidate(due_date="2026-04-20T23:59:00+07:00")

        self.assertTrue(self.repository.edit_extracted_task(task))

        cursor = self.connection.cursor.return_value
        update_call = next(
            c
            for c in cursor.execute.call_args_list
            if "UPDATE [Temp_Extracted_Task]" in c.args[0]
        )
        self.assertEqual(update_call.args[3], datetime(2026, 4, 20, 16, 59))

    def test_edit_extracted_task_treats_blank_due_date_as_none(self):
        task = self._candidate(due_date="   ")

        self.assertTrue(self.repository.edit_extracted_task(task))

        cursor = self.connection.cursor.return_value
        update_call = next(
            c
            for c in cursor.execute.call_args_list
            if "UPDATE [Temp_Extracted_Task]" in c.args[0]
        )
        self.assertIsNone(update_call.args[3])

    def test_delete_extracted_task_commits_and_rejects_missing_candidate(self):
        cursor = self.connection.cursor.return_value
        cursor.rowcount = 1

        self.assertTrue(self.repository.delete_extracted_task(7))
        self.assertIn(
            "DELETE FROM Temp_Extracted_Task",
            cursor.execute.call_args.args[0],
        )
        self.connection.commit.assert_called_once_with()

        cursor.rowcount = 0
        self.connection.commit.reset_mock()
        self.assertFalse(self.repository.delete_extracted_task(404))
        self.connection.commit.assert_not_called()

    def test_delete_extracted_task_rolls_back_on_database_error(self):
        cursor = self.connection.cursor.return_value
        cursor.execute.side_effect = RuntimeError("database failure")

        with self.assertLogs("app.services.extraction.repository", level="ERROR"):
            self.assertFalse(self.repository.delete_extracted_task(7))

        calls = self.connection.mock_calls
        self.assertLess(calls.index(call.rollback()), calls.index(call.close()))


if __name__ == "__main__":
    unittest.main()
