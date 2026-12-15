"""This file contains all database services that are implemented in each repository"""

from .auth.repository import (
    AuthRepository,
)
from .extraction.repository import ExtractionRepository
from .feedback.repository import FeedbackRepository
from .messaging.repository import MessagingRepository
from .notifications.repository import NotificationRepository
from .organization.repository import OrganizationRepository
from .performance_review.repository import PerformanceReviewRepository
from .projects.repository import ProjectRepository
from .summaries.repository import SummaryRepository
from .tasks.repository import TaskRepository


class DatabaseServices:
    """This class contains all database services that are implemented in each repository"""

    def __init__(self, connection_factory=None):
        self.auth = AuthRepository(connection_factory=connection_factory)
        self.extraction = ExtractionRepository(connection_factory=connection_factory)
        self.feedback = FeedbackRepository(connection_factory=connection_factory)
        self.messaging = MessagingRepository(connection_factory=connection_factory)
        self.notifications = NotificationRepository(
            connection_factory=connection_factory
        )
        self.organization = OrganizationRepository(
            connection_factory=connection_factory
        )
        self.performance_review = PerformanceReviewRepository(
            connection_factory=connection_factory
        )
        self.projects = ProjectRepository(connection_factory=connection_factory)
        self.summaries = SummaryRepository(connection_factory=connection_factory)
        self.tasks = TaskRepository(connection_factory=connection_factory)
