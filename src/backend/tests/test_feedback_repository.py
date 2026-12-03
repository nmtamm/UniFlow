import unittest
from unittest.mock import Mock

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


if __name__ == "__main__":
    unittest.main()
