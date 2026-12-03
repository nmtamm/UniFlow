import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import organize_router
from app.schemas.purpose import Purpose, PurposeProposal
from app.schemas.sprint import Sprint, SprintProposal
from app.utils.auth_token import create_access_token


def make_client() -> TestClient:
    app = FastAPI()
    app.include_router(organize_router.router, prefix="/api")
    return TestClient(app)


class OrganizeApiTests(unittest.TestCase):
    def setUp(self):
        self.client = make_client()
        self.headers = {"Authorization": f"Bearer {create_access_token(1)}"}
        # Patch role check to Manager by default
        self.role_patcher = patch(
            "app.services.projects.repository.ProjectRepository.get_role",
            return_value="Manager",
        )
        self.role_patcher.start()

    def tearDown(self):
        self.role_patcher.stop()

    def test_unauthenticated_request_returns_401(self):
        res = self.client.post(
            "/api/projects/1/sprints",
            json={
                "name": "Sprint 4",
                "start_date": "2026-12-01",
                "end_date": "2026-12-10",
            },
        )
        self.assertEqual(res.status_code, 401)

    def test_non_manager_request_returns_403(self):
        with patch(
            "app.services.projects.repository.ProjectRepository.get_role",
            return_value="Member",
        ):
            res = self.client.post(
                "/api/projects/1/sprints",
                json={
                    "name": "Sprint 4",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-10",
                },
                headers=self.headers,
            )
            self.assertEqual(res.status_code, 403)

    def test_create_sprint_returns_201_and_validates_dates(self):
        bad = self.client.post(
            "/api/projects/1/sprints",
            json={
                "name": "Sprint X",
                "description": "Invalid dates",
                "start_date": "2026-12-10",
                "end_date": "2026-12-01",
            },
            headers=self.headers,
        )
        self.assertEqual(bad.status_code, 400)

        created = Sprint(
            id=15,
            name="Sprint 4",
            description="API wiring",
            start_date="2026-12-01",
            end_date="2026-12-10",
            project_id=1,
        )
        with patch(
            "app.services.organization.repository.OrganizationRepository.create_sprint",
            return_value=created,
        ):
            res = self.client.post(
                "/api/projects/1/sprints",
                json={
                    "name": "Sprint 4",
                    "description": "API wiring",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-10",
                },
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["id"], 15)
        self.assertEqual(res.json()["project_id"], 1)

    def test_create_sprint_returns_503_when_db_stub_not_implemented(self):
        with patch(
            "app.services.organization.repository.OrganizationRepository.create_sprint",
            side_effect=NotImplementedError("not wired"),
        ):
            res = self.client.post(
                "/api/projects/1/sprints",
                json={
                    "name": "Sprint 4",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-10",
                },
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 503)

    def test_create_purpose_returns_201(self):
        created = Purpose(id=25, description="Backend", project_id=1)
        with patch(
            "app.services.organization.repository.OrganizationRepository.create_purpose",
            return_value=created,
        ):
            res = self.client.post(
                "/api/projects/1/purposes",
                json={"description": "Backend"},
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["id"], 25)

    def test_manual_sprint_and_purpose_assignments_return_204(self):
        with patch(
            "app.services.organization.repository.OrganizationRepository.assign_tasks_to_sprint"
        ) as mock_sprint:
            res = self.client.post(
                "/api/projects/1/sprint-assignments",
                json={"sprint_id": 11, "task_ids": [1, 2]},
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 204)
        mock_sprint.assert_called_once_with(project_id=1, sprint_id=11, task_ids=[1, 2])

        with patch(
            "app.services.organization.repository.OrganizationRepository.assign_tasks_to_purpose"
        ) as mock_purpose:
            res = self.client.post(
                "/api/projects/1/purpose-assignments",
                json={"purpose_id": 21, "task_ids": [3]},
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 204)
        mock_purpose.assert_called_once_with(project_id=1, purpose_id=21, task_ids=[3])

    def test_ai_sprint_and_purpose_proposals_and_apply(self):
        sprint_proposal = SprintProposal(
            proposal_id="sp-1",
            sprints=[
                {
                    "sprint_key": "new-1",
                    "sprint_id": None,
                    "name": "Sprint AI",
                    "description": "Auto",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-08",
                }
            ],
            assignments=[{"task_id": 10, "sprint_key": "new-1", "reason": "Fits window"}],
        )
        with (
            patch(
                "app.services.organization.repository.OrganizationRepository.get_project_sprints",
                return_value=[],
            ),
            patch(
                "app.services.organization.repository.OrganizationRepository.get_unsprinted_tasks",
                return_value=[{"id": 10, "title": "Build API"}],
            ),
            patch(
                "app.routers.organize_router.GeminiService.propose_sprints_with_ai",
                return_value=sprint_proposal,
            ),
        ):
            res = self.client.post(
                "/api/projects/1/sprint-proposals",
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["proposal_id"], "sp-1")

        with patch(
            "app.services.organization.repository.OrganizationRepository.apply_sprint_proposal_to_db"
        ):
            apply_res = self.client.post(
                "/api/projects/1/sprint-proposals/sp-1/apply",
                json=sprint_proposal.model_dump(exclude={"proposal_id"}),
                headers=self.headers,
            )
        self.assertEqual(apply_res.status_code, 204)

        purpose_proposal = PurposeProposal(
            proposal_id="pp-1",
            purposes=[{"purpose_key": "new-1", "purpose_id": None, "description": "Testing"}],
            assignments=[{"task_id": 10, "purpose_key": "new-1", "reason": "QA work"}],
        )
        with (
            patch(
                "app.services.organization.repository.OrganizationRepository.get_project_purposes",
                return_value=[],
            ),
            patch(
                "app.services.organization.repository.OrganizationRepository.get_unpurposed_tasks",
                return_value=[{"id": 10, "title": "Write tests"}],
            ),
            patch(
                "app.routers.organize_router.GeminiService.propose_purposes_with_ai",
                return_value=purpose_proposal,
            ),
        ):
            res = self.client.post(
                "/api/projects/1/purpose-proposals",
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["proposal_id"], "pp-1")

        with patch(
            "app.services.organization.repository.OrganizationRepository.apply_purpose_proposal_to_db"
        ):
            apply_res = self.client.post(
                "/api/projects/1/purpose-proposals/pp-1/apply",
                json=purpose_proposal.model_dump(exclude={"proposal_id"}),
                headers=self.headers,
            )
        self.assertEqual(apply_res.status_code, 204)
