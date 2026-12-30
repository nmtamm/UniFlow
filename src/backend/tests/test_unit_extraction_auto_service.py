import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from app.schemas.project import AutoServiceStatus
from app.services.extraction.service import ExtractionService


class ExtractionAutoServiceTests(unittest.TestCase):

    def test_service_owns_extraction_repository_by_default(self):
        with patch("app.services.extraction.service.DatabaseServices") as db_services_cls:
            service = ExtractionService()

        db_services_cls.assert_called_once_with()
        self.assertIs(service.backend, db_services_cls.return_value.extraction)


if __name__ == "__main__":
    unittest.main()
