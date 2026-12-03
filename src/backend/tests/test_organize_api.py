import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import organize_router
from app.schemas.purpose import Purpose, PurposeProposal
from app.schemas.sprint import Sprint, SprintProposal
from app.services.organization.pending import PendingProposals
from app.services.organization.pending_repository import InMemoryPendingProposalRepository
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
        sprint_store = PendingProposals("sprint")
        pending_sprint = sprint_store.replace(
            1, None,
            {
                "sprints": [{"sprint_id": 11, "sprint_key": "sprint-11"}],
                "assignments": [
                    {"task_id": task_id, "sprint_key": "sprint-11"} for task_id in (1, 3)
                ],
            },
            {1, 3}, {11},
        )["proposal"]
        with (
            patch.object(organize_router, "_SPRINT_PROPOSALS", sprint_store),
            patch(
                "app.services.organization.repository.OrganizationRepository.assign_tasks_to_sprint"
            ) as mock_sprint,
        ):
            mock_sprint.side_effect = NotImplementedError("SQL write failed")
            failed = self.client.post(
                "/api/projects/1/sprint-assignments",
                json={"sprint_id": 11, "task_ids": [1, 2]},
                headers=self.headers,
            )
            self.assertEqual(failed.status_code, 503)
            self.assertEqual(sprint_store.read(1, {1, 3})["proposal"], pending_sprint)
            mock_sprint.reset_mock(side_effect=True)
            res = self.client.post(
                "/api/projects/1/sprint-assignments",
                json={"sprint_id": 11, "task_ids": [1, 2]},
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 204)
        mock_sprint.assert_called_once_with(project_id=1, sprint_id=11, task_ids=[1, 2])
        updated = sprint_store.read(1, {3})["proposal"]
        self.assertEqual(updated["proposal_id"], pending_sprint["proposal_id"])
        self.assertEqual(updated["revision"], pending_sprint["revision"] + 1)
        self.assertEqual([item["task_id"] for item in updated["assignments"]], [3])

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
        sprint_repository = InMemoryPendingProposalRepository("sprint")
        purpose_repository = InMemoryPendingProposalRepository("purpose")
        sprint_store = PendingProposals("sprint", sprint_repository)
        purpose_store = PendingProposals("purpose", purpose_repository)
        for name, store in (
            ("_SPRINT_PROPOSALS", sprint_store),
            ("_PURPOSE_PROPOSALS", purpose_store),
        ):
            patcher = patch.object(organize_router, name, store)
            patcher.start()
            self.addCleanup(patcher.stop)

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
            assignments=[
                {"task_id": task_id, "sprint_key": "new-1", "reason": "Fits window"}
                for task_id in (10, 11)
            ],
        )
        with (
            patch.object(organize_router, "GEMINI_API_KEYS", ["test-key"]),
            patch(
                "app.services.organization.repository.OrganizationRepository.get_project_sprints",
                return_value=[],
            ),
            patch(
                "app.services.organization.repository.OrganizationRepository.get_unsprinted_tasks",
                return_value=[{"id": 10, "title": "Build API"}, {"id": 11, "title": "Review API"}],
            ),
            patch(
                "app.routers.organize_router.GeminiService.propose_sprints_with_ai",
                return_value=sprint_proposal,
            ),
        ):
            res = self.client.post(
                "/api/projects/1/sprint-proposals",
                json={"expected_proposal": None},
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 200)
        sprint = res.json()["proposal"]
        self.assertEqual(res.json()["remaining_task_count"], 0)
        self.assertEqual(sprint["assignments"][0]["task_id"], 10)

        with (
            patch(
                "app.services.organization.repository.OrganizationRepository.apply_sprint_proposal_to_db"
            ) as sql_apply,
            patch(
                "app.services.organization.repository.OrganizationRepository.get_unsprinted_tasks",
                return_value=[{"id": 10}],
            ),
        ):
            url = f"/api/projects/1/sprint-proposals/{sprint['proposal_id']}/apply"
            conflict = self.client.post(
                url,
                json={"expected_revision": sprint["revision"]},
                headers=self.headers,
            )
            self.assertEqual(conflict.status_code, 409)
            self.assertFalse(sprint_repository.simulated_assignments)
            reviewed = sprint_store.read(1, {10})["proposal"]
            self.assertEqual(reviewed["proposal_id"], sprint["proposal_id"])
            self.assertEqual(reviewed["revision"], sprint["revision"] + 1)
            self.assertEqual([item["task_id"] for item in reviewed["assignments"]], [10])
            apply_res = self.client.post(
                url,
                json={"expected_revision": reviewed["revision"]},
                headers=self.headers,
            )
        self.assertEqual(apply_res.status_code, 204)
        sql_apply.assert_not_called()
        self.assertIn(
            sprint_repository.simulated_assignments[1][10],
            sprint_repository.simulated_targets[1],
        )

        purpose_proposal = PurposeProposal(
            proposal_id="pp-1",
            purposes=[{"purpose_key": "new-1", "purpose_id": None, "description": "Testing"}],
            assignments=[{"task_id": 10, "purpose_key": "new-1", "reason": "QA work"}],
        )
        with (
            patch.object(organize_router, "GEMINI_API_KEYS", ["test-key"]),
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
                json={"expected_proposal": None},
                headers=self.headers,
            )
        self.assertEqual(res.status_code, 200)
        purpose = res.json()["proposal"]
        self.assertEqual(res.json()["remaining_task_count"], 0)
        self.assertEqual(purpose["assignments"][0]["task_id"], 10)

        with (
            patch(
                "app.services.organization.repository.OrganizationRepository.apply_purpose_proposal_to_db"
            ) as sql_apply,
            patch(
                "app.services.organization.repository.OrganizationRepository.get_unpurposed_tasks",
                return_value=[{"id": 10}],
            ),
        ):
            apply_res = self.client.post(
                f"/api/projects/1/purpose-proposals/{purpose['proposal_id']}/apply",
                json={"expected_revision": purpose["revision"]},
                headers=self.headers,
            )
        self.assertEqual(apply_res.status_code, 204)
        sql_apply.assert_not_called()
        self.assertIn(
            purpose_repository.simulated_assignments[1][10],
            purpose_repository.simulated_targets[1],
        )
