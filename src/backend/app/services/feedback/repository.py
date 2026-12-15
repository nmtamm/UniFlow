"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging

from ...database.database_connection import get_db_connection
from ...schemas.assignment_feedback import AssignmentFeedback, AssignmentFeedbackResponse
from ...utils.datetime import to_naive_utc_datetime, to_utc_isoformat

logger = logging.getLogger(__name__)


class FeedbackRepository:
    """Database-backed persistence operations for assignment feedback."""

    _UPDATE_COLUMNS = {
        "task_id": "[task_id]",
        "member_feedback": "[member_feedback]",
        "manager_response": "[manager_response]",
        "reason": "[reason]",
        "requested_due_date": "[requested_due_date]",
        "status": "[status]",
    }

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    def update_feedback_record(self, cursor, feedback_id: int, updates: dict) -> bool:
        """Apply allowlisted Feedback-column updates using an existing cursor."""
        unknown_fields = updates.keys() - self._UPDATE_COLUMNS.keys()
        if unknown_fields:
            raise ValueError(f"Unsupported Feedback update fields: {sorted(unknown_fields)}")
        if not updates:
            return False

        fields = list(updates)
        set_clause = ", ".join(
            f"{self._UPDATE_COLUMNS[field]} = ?" for field in fields
        )
        cursor.execute(
            f"UPDATE [Feedback] SET {set_clause} WHERE [id] = ?",
            *(updates[field] for field in fields),
            feedback_id,
        )
        return cursor.rowcount != 0

    def get_assignment_feedback(self):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute("""
                    SELECT id, task_id, member_feedback, manager_response, reason, requested_due_date, status
                    FROM Feedback
                    """)
                feedbacks = []
                for row in cursor.fetchall():
                    cursor.execute(
                        "SELECT project_id, user_id FROM Task WHERE id = ?", (row[1],)
                    )
                    project_row = cursor.fetchone()
                    project_id = project_row[0] if project_row else None
                    requester_id = project_row[1] if project_row else None

                    feedback = AssignmentFeedback(
                        id=row[0],
                        task_id=row[1],
                        project_id=project_id,
                        requester_id=requester_id,
                        reason=row[4],
                        member_feedback=row[2],
                        manager_response=row[3],
                        requested_due_date=to_utc_isoformat(row[5]),
                        status=row[6],
                    )
                    feedbacks.append(feedback)
                return feedbacks
            except Exception as e:
                logger.error(f"Error retrieving assignment feedback: {e}")
            finally:
                conn.close()

    def create_assignment_feedback(self, feedback: AssignmentFeedbackResponse):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    INSERT INTO Feedback (task_id, member_feedback, manager_response, reason, requested_due_date, status)
                    VALUES (?, ?, ?, ?, ?, ?)
                    SELECT CAST(SCOPE_IDENTITY() AS INT);
                    """,
                    (
                        feedback.task_id,
                        feedback.member_feedback,
                        feedback.manager_response,
                        feedback.reason,
                        to_naive_utc_datetime(feedback.requested_due_date),
                        feedback.status,
                    ),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        f"Failed to insert assignment feedback for task_id {feedback.task_id}. No changes made."
                    )
                    return False
                return True
            except Exception as e:
                conn.rollback()
                logger.error(f"Error creating assignment feedback: {e}")
                return False
            finally:
                conn.close()

    def update_assignment_feedback(self, feedback: AssignmentFeedbackResponse):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                updated = self.update_feedback_record(
                    cursor,
                    feedback.id,
                    {
                        "task_id": feedback.task_id,
                        "member_feedback": feedback.member_feedback,
                        "manager_response": feedback.manager_response,
                        "reason": feedback.reason,
                        "requested_due_date": to_naive_utc_datetime(
                            feedback.requested_due_date
                        ),
                        "status": feedback.status,
                    },
                )
                if not updated:
                    logger.warning(
                        f"No assignment feedback found with id {feedback.id} to update. No changes made."
                    )
                    return False
                conn.commit()
                return True
            except Exception as e:
                conn.rollback()
                logger.error(
                    f"Error updating assignment feedback with id {feedback.id}: {e}"
                )
                return False
            finally:
                conn.close()

    def reply_to_assignment_feedback(
        self, assignment_feedback_id: int, manager_response: str, status: str
    ):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                updated = self.update_feedback_record(
                    cursor,
                    assignment_feedback_id,
                    {"manager_response": manager_response, "status": status},
                )
                if not updated:
                    logger.warning(
                        f"No assignment feedback found with id {assignment_feedback_id} to reply. No changes made."
                    )
                    return False
                conn.commit()
                return True
            except Exception as e:
                conn.rollback()
                logger.error(
                    f"Error replying to assignment feedback with id {assignment_feedback_id}: {e}"
                )
                return False
            finally:
                conn.close()
