import unittest
from datetime import datetime
from unittest.mock import Mock

from app.schemas.assignment_feedback import AssignmentFeedbackResponse
from app.services.feedback.repository import FeedbackRepository
from app.services.feedback.service import FeedbackService


class FeedbackRepositoryTests(unittest.TestCase):
    def test_reply_updates_feedback_and_commits(self):
        connection = Mock()
        connection.cursor.return_value.rowcount = 1
        backend = FeedbackRepository(connection_factory=lambda: connection)

        self.assertTrue(
            backend.reply_to_assignment_feedback(
                assignment_feedback_id=14,
                manager_response="Please revise the deadline.",
                status="reviewed",
            )
        )

        cursor = connection.cursor.return_value
        self.assertEqual(
            cursor.execute.call_args.args,
            (
                "UPDATE [Feedback] SET [manager_response] = ?, [status] = ? "
                "WHERE [id] = ?",
                "Please revise the deadline.",
                "reviewed",
                14,
            ),
        )
        connection.commit.assert_called_once_with()
        connection.close.assert_called_once_with()

    def test_update_feedback_record_rejects_unknown_columns(self):
        backend = FeedbackRepository(connection_factory=Mock())

        with self.assertRaisesRegex(ValueError, "Unsupported Feedback update fields"):
            backend.update_feedback_record(Mock(), 14, {"unexpected": "value"})

    def test_feedback_service_owns_repository_by_default(self):
        service = FeedbackService()

        self.assertIsInstance(service.backend, FeedbackRepository)

    def test_create_and_update_feedback_convert_requested_due_date_to_naive_utc(self):
        connection = Mock()
        connection.cursor.return_value.rowcount = 1
        backend = FeedbackRepository(connection_factory=lambda: connection)
        feedback = AssignmentFeedbackResponse(
            id=14,
            task_id=5,
            project_id=1,
            requester_id=2,
            reason="deadline",
            member_feedback="Need more time",
            manager_response=None,
            requested_due_date="2026-12-20T23:59:00+07:00",
            status="open",
        )

        self.assertTrue(backend.create_assignment_feedback(feedback))
        insert_params = connection.cursor.return_value.execute.call_args.args[1]
        self.assertEqual(insert_params[4], datetime(2026, 12, 20, 16, 59))

        self.assertTrue(backend.update_assignment_feedback(feedback))
        update_args = connection.cursor.return_value.execute.call_args.args
        self.assertEqual(update_args[5], datetime(2026, 12, 20, 16, 59))

    def test_get_assignment_feedback_serializes_requested_due_date_as_utc(self):
        connection = Mock()
        cursor = connection.cursor.return_value
        cursor.fetchall.return_value = [
            (
                14,
                5,
                "Need more time",
                None,
                "deadline",
                datetime(2026, 12, 20, 16, 59),
                "open",
            )
        ]
        cursor.fetchone.return_value = (1, 2)
        backend = FeedbackRepository(connection_factory=lambda: connection)

        result = backend.get_assignment_feedback()

        self.assertEqual(result[0].requested_due_date, "2026-12-20T16:59:00+00:00")


if __name__ == "__main__":
    unittest.main()
