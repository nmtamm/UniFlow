import unittest

from app.services.database_services import DatabaseServices
from app.services.reminders.service import ReminderService


class ReminderServiceTests(unittest.TestCase):
    def test_reminder_service_owns_database_services_by_default(self):
        service = ReminderService()

        self.assertIsInstance(service.database_services, DatabaseServices)


if __name__ == "__main__":
    unittest.main()
