"""This file contains all database services that are implemented in each repository"""

from .auth.repository import (
    AuthRepository,
    AuthRepositoryUnavailable,
    DuplicateUsernameError,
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

    def __init__(self):
        self.auth = AuthRepository()
        self.auth_unavailable = AuthRepositoryUnavailable()
        self.duplicate_username_error = DuplicateUsernameError()
        self.extraction = ExtractionRepository()
        self.feedback = FeedbackRepository()
        self.messaging = MessagingRepository()
        self.notifications = NotificationRepository()
        self.organization = OrganizationRepository()
        self.performance_review = PerformanceReviewRepository()
        self.projects = ProjectRepository()
        self.summaries = SummaryRepository()
        self.tasks = TaskRepository()
