from app.services.reminders.repository import ReminderRepository
from app.services.reminders.service import ReminderService


def test_reminder_service_defaults_to_reminder_repository():
    service = ReminderService()

    assert isinstance(service.backend, ReminderRepository)
