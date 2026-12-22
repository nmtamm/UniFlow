import unittest
from unittest.mock import Mock

from app.services.organization.repository import OrganizationRepository
from app.services.organization.service import OrganizationService


class OrganizationRepositoryTests(unittest.TestCase):
    def test_create_sprint_uses_backend_connection_and_commits(self):
        connection = Mock()
        connection.cursor.return_value.fetchone.side_effect = [(1,), (42,)]
        backend = OrganizationRepository(connection_factory=lambda: connection)

        sprint = backend.create_sprint(
            project_id=1,
            name="Sprint 1",
            description="Initial sprint",
            start_date="2026-12-01",
            end_date="2026-12-10",
        )

        self.assertEqual(sprint.id, 42)
        self.assertEqual(sprint.project_id, 1)
        self.assertEqual(connection.cursor.return_value.execute.call_count, 2)
        connection.commit.assert_called_once_with()
        connection.close.assert_called_once_with()

    def test_organization_service_owns_repository_by_default(self):
        service = OrganizationService()

        self.assertIsInstance(service.backend, OrganizationRepository)


if __name__ == "__main__":
    unittest.main()
