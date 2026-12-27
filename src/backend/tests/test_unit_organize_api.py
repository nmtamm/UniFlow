"""Contract tests for project organization router, service, and repository."""

import json
import os
import unittest
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.organization import OrganizationError
from app.routers import organize_router
from app.routers.project_ai_run_routes import get_project_runs
from app.schemas.purpose import (
    GeneratedPurpose,
    GeneratedPurposeProposal,
    GeneratedPurposeProposals,
    Purpose,
)
from app.schemas.sprint import (
    GeneratedSprint,
    GeneratedSprintProposal,
    GeneratedSprintProposals,
    Sprint,
)
from app.schemas.task import TaskResponse
from app.services.organization.service import OrganizationService
from app.services.ai.project_runs import ProjectRuns, RunResult
from app.services.ai.provider import GeminiProvider
from app.services.ai.run_repository import CandidateKey, Claim, KeySnapshot
from app.utils.auth_token import create_access_token


def make_client() -> TestClient:
    app = FastAPI()
    app.include_router(organize_router.router, prefix="/api")
    return TestClient(app)


class OrganizeApiTests(unittest.TestCase):
    def setUp(self):
        feature = patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"})
        feature.start()
        self.addCleanup(feature.stop)
        self.org_service = Mock()
        self.org_service.require_manager = AsyncMock(return_value=None)
        self.org_service.validate_sprint_dates.side_effect = (
            OrganizationService.validate_sprint_dates
        )
        self.org_service.create_sprint = AsyncMock()
        self.org_service.create_purpose = AsyncMock()
        self.org_service.get_project_sprints = AsyncMock(return_value=[])
        self.org_service.get_project_purposes = AsyncMock(return_value=[])
        self.org_service.get_unsprinted_tasks = AsyncMock(return_value=[])
        self.org_service.get_unpurposed_tasks = AsyncMock(return_value=[])
        self.org_service.get_proposal_assignments = AsyncMock(return_value=[])
        self.org_service.add_or_update_proposal = AsyncMock(return_value=None)
        self.org_service.create_sprint_proposal = AsyncMock()
        self.org_service.create_purpose_proposal = AsyncMock()
        self.org_service.update_sprint_proposed_status = AsyncMock(return_value=None)
        self.org_service.update_purpose_proposed_status = AsyncMock(return_value=None)
        self.org_service.delete_proposal = AsyncMock(return_value=None)

        self.task_service = Mock()
        self.task_service.get_project_tasks = AsyncMock(
            return_value=[
                SimpleNamespace(
                    id=i, project_id=1, personal=False, sprint_id=None, purpose_id=None
                )
                for i in (10, 12)
            ]
        )
        self.task_service.update_task_sprint_id = AsyncMock(return_value=None)
        self.task_service.update_task_purpose_id = AsyncMock(return_value=None)

        self.org_patcher = patch(
            "app.routers.organize_router.OrganizationService",
            return_value=self.org_service,
        )
        self.task_patcher = patch(
            "app.routers.organize_router.TaskService",
            return_value=self.task_service,
        )
        self.org_patcher.start()
        self.task_patcher.start()
        self.addCleanup(self.org_patcher.stop)
        self.addCleanup(self.task_patcher.stop)

        self.client = make_client()
        self.addCleanup(self.client.close)

    @patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "true"})
    def test_proposal_generation_requires_signed_manager_before_loading_project(self):
        path = "/api/1/projects/1/sprint-proposals"
        headers = {"Authorization": f"Bearer {create_access_token(1)}"}
        self.assertEqual(self.client.post(path, json={}).status_code, 401)
        demo = {"Authorization": "Bearer sprint-demo-user-1"}
        self.assertEqual(self.client.post(path, headers=demo, json={}).status_code, 401)
        forged = self.client.post(path.replace("/1/projects/", "/2/projects/"), headers=headers, json={})
        self.assertEqual(forged.status_code, 403)
        self.org_service.require_manager.assert_not_awaited()
        self.org_service.require_manager.side_effect = OrganizationError(403, "Manager required")
        self.assertEqual(self.client.post(path, headers=headers, json={}).status_code, 403)
        self.task_service.get_project_tasks.assert_not_awaited()

    @patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "true"})
    def test_byo_generation_filters_candidates_and_returns_reloaded_assignments(self):
        backend = Mock()
        service = OrganizationService(backend)
        service.database_services = Mock()
        service.database_services.projects.get_role.return_value = "Manager"
        task = TaskResponse(
            id=10, project_id=1, user_id=2, status="to-do", personal=False,
            parent_task_id=None, sprint_id=None, purpose_id=None, resources=[],
        )
        tasks = [
            task,
            task.model_copy(update={"id": 12, "personal": True}),
            task.model_copy(update={"id": 13, "project_id": 2}),
        ]
        self.task_service.get_project_tasks.return_value = tasks
        service.database_services.tasks.get_project_tasks.return_value = tasks[:2]
        self.enterContext(patch.object(organize_router, "OrganizationService", return_value=service))
        repository = Mock()
        repository.claim.return_value = Claim("processing", "lease")
        repository.keys.return_value = KeySnapshot(True, 1, [CandidateKey(5, b"project")], {})
        repository.key_revision_matches.return_value = True
        repository.finish.return_value = None
        runs = ProjectRuns(
            repository=repository, models=["model"], shared_keys=["shared"],
            key_protection=lambda: SimpleNamespace(reveal=lambda value: value.decode()),
        )
        self.client.app.dependency_overrides[get_project_runs] = lambda: runs
        factory = self.enterContext(patch.object(GeminiProvider, "_client"))
        generate = factory.return_value.__enter__.return_value.models.generate_content
        headers = {"Authorization": f"Bearer {create_access_token(1)}"}
        sprint = Sprint(
            id=11, project_id=1, name="Sprint", description=None, is_proposed=True,
            start_date="2027-01-01", end_date="2027-01-08",
        )
        purpose = Purpose(id=21, project_id=1, description="Testing", is_proposed=True)
        for kind, group in (("sprint", sprint), ("purpose", purpose)):
            with self.subTest(kind=kind):
                backend.reset_mock()
                factory.reset_mock()
                getattr(backend, f"get_project_{kind}s").side_effect = [[], [group]]
                getattr(backend, f"create_{kind}").return_value = group
                generated = group.model_dump(exclude={"is_proposed"})
                generated["id"] = None
                generate.return_value = SimpleNamespace(
                    text=json.dumps({"proposals": [{kind: generated, "task_ids": [10]}]})
                )

                backend.get_proposal_assignments.side_effect = [
                    [], [], [{"task_id": 10, f"{kind}_id": group.id}],
                ]
                response = self.client.post(
                    f"/api/1/projects/1/{kind}-proposals", headers=headers, json={}
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["remaining_task_count"], 0)
                self.assertEqual(
                    response.json()["proposal"]["assignments"],
                    [{"task_id": 10, f"{kind}_key": str(group.id)}],
                )
                factory.assert_called_once_with("project")
                prompt = generate.call_args.kwargs["contents"]
                inputs = json.loads(prompt.rsplit("# Input\n", 1)[1])
                candidates = inputs["unsprinted_tasks" if kind == "sprint" else "unpurposed_tasks"]
                self.assertEqual([candidate["id"] for candidate in candidates], [10])
                backend.add_or_update_proposal.assert_called_once_with(
                    sprint_id=group.id if kind == "sprint" else None,
                    purpose_id=group.id if kind == "purpose" else None,
                    task_ids=[10],
                )

    @patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "true"})
    def test_byo_generation_preserves_draft_shape_and_surfaces_wait(self):
        runs = Mock()
        runs.now.return_value = datetime(2026, 1, 1)
        runs.run_proposal = AsyncMock(return_value=RunResult("completed", "Generated"))
        self.client.app.dependency_overrides[get_project_runs] = lambda: runs
        headers = {"Authorization": f"Bearer {create_access_token(1)}"}
        for kind in ("sprint", "purpose"):
            path = f"/api/1/projects/1/{kind}-proposals"
            response = self.client.post(path, headers=headers, json={})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"proposal": None, "remaining_task_count": 2})
            plan = runs.run_proposal.await_args.args[0]
            self.assertEqual((plan.kind, plan.project_id), (kind, 1))
            self.assertEqual(runs.run_proposal.await_args.kwargs, {"user_id": 1})
        self.org_service.create_sprint_proposal.assert_not_awaited()
        self.org_service.create_purpose_proposal.assert_not_awaited()
        runs.run_proposal.return_value = RunResult(
            "idle", "Please wait.", "cooldown", runs.now() + timedelta(seconds=10.5)
        )
        response = self.client.post(path, headers=headers, json={})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["Retry-After"], "11")
        self.assertEqual(response.json(), {"detail": "Please wait.", "code": "cooldown"})
        runs.run_proposal.reset_mock()
        self.task_service.get_project_tasks.return_value = []
        self.assertEqual(self.client.post(path, headers=headers, json={}).status_code, 200)
        runs.run_proposal.assert_not_awaited()

    def test_personal_only_draft_get_is_read_only_and_generate_cleans_without_ai(self):
        self.task_service.get_project_tasks.return_value = [
            SimpleNamespace(
                id=5, project_id=1, personal=True, sprint_id=None, purpose_id=None
            )
        ]
        self.org_service.get_project_purposes.return_value = [
            Purpose(id=1, project_id=1, is_proposed=False, description="Existing")
        ]
        self.org_service.get_proposal_assignments.return_value = [
            {"task_id": 5, "purpose_id": 1, "sprint_id": None}
        ]
        path = "/api/1/projects/1/purpose-proposals"
        empty = {"proposal": None, "remaining_task_count": 0}
        self.assertEqual(self.client.get(path).json(), empty)
        self.org_service.delete_proposal.assert_not_awaited()
        self.assertEqual(self.client.post(path, json={}).json(), empty)
        self.org_service.delete_proposal.assert_awaited_once_with(
            task_id=5, sprint=False, purpose=True
        )
        self.org_service.create_purpose_proposal.assert_not_called()

    def test_edit_and_explicit_remove_use_database_state(self):
        for kind, group, field in [
            (
                "sprint",
                Sprint(
                    id=42,
                    project_id=1,
                    is_proposed=True,
                    name="Draft",
                    description=None,
                    start_date="2026-12-01",
                    end_date="2026-12-08",
                ),
                "name",
            ),
            (
                "purpose",
                Purpose(id=42, project_id=1, is_proposed=True, description="Draft"),
                "description",
            ),
        ]:
            with self.subTest(kind=kind):
                path = f"/api/1/projects/1/{kind}-proposals"
                revised = group.model_copy(update={field: "Updated"})
                read = getattr(self.org_service, f"get_project_{kind}s")
                read.side_effect = [[group], [revised], [revised], []]
                update = AsyncMock()
                remove = AsyncMock()
                setattr(self.org_service, f"update_{kind}_record", update)
                setattr(self.org_service, f"clean_up_{kind}s", remove)
                item = revised.model_dump(exclude={"id"})
                item.update(
                    {
                        f"{kind}_key": "42",
                        f"{kind}_id": 42,
                        "is_proposed": False,
                        "project_id": 2,
                    }
                )
                result = self.client.put(
                    path, json={f"{kind}s": [item], "assignments": []}
                )
                self.assertEqual(result.status_code, 200, result.text)
                self.assertTrue(result.json()["proposal"][kind + "s"][0]["is_proposed"])
                update.assert_awaited_once_with(42, {field: "Updated"})
                result = self.client.put(
                    path,
                    json={
                        f"{kind}s": [],
                        "assignments": [],
                        f"removed_{kind}_ids": [42],
                    },
                )
                self.assertEqual(result.status_code, 200, result.text)
                self.assertIsNone(result.json()["proposal"])
                remove.assert_awaited_once_with([42])

    def test_edit_returns_conflict_when_update_did_not_persist(self):
        self.org_service.get_project_purposes.return_value = [
            Purpose(id=42, project_id=1, is_proposed=True, description="Original")
        ]
        self.org_service.update_purpose_record = AsyncMock()
        response = self.client.put(
            "/api/1/projects/1/purpose-proposals",
            json={
                "purposes": [
                    {"purpose_key": "42", "purpose_id": 42, "description": "New"}
                ],
                "assignments": [],
            },
        )
        self.assertEqual(response.status_code, 409)

    def test_create_sprint_returns_201_and_validates_name_and_dates(self):
        blank_name = self.client.post(
            "/api/1/projects/1/sprints",
            json={
                "name": "   ",
                "start_date": "2026-12-01",
                "end_date": "2026-12-10",
            },
        )
        self.assertEqual(blank_name.status_code, 422)

        bad_dates = self.client.post(
            "/api/1/projects/1/sprints",
            json={
                "name": "Sprint X",
                "description": "Invalid dates",
                "start_date": "2026-12-10",
                "end_date": "2026-12-01",
            },
        )
        self.assertEqual(bad_dates.status_code, 400)

        self.org_service.create_sprint.return_value = Sprint(
            id=15,
            name="Sprint 4",
            description="API wiring",
            start_date="2026-12-01",
            end_date="2026-12-10",
            project_id=1,
            is_proposed=False,
        )
        res = self.client.post(
            "/api/1/projects/1/sprints",
            json={
                "name": "  Sprint 4  ",
                "description": "  API wiring  ",
                "start_date": "2026-12-01",
                "end_date": "2026-12-10",
            },
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["id"], 15)
        self.assertEqual(res.json()["project_id"], 1)
        self.org_service.create_sprint.assert_awaited_once_with(
            project_id=1,
            name="Sprint 4",
            description="API wiring",
            start_date="2026-12-01",
            end_date="2026-12-10",
        )

    def test_create_purpose_returns_201_and_rejects_blank_description(self):
        blank = self.client.post(
            "/api/1/projects/1/purposes",
            json={"description": "   "},
        )
        self.assertEqual(blank.status_code, 422)

        self.org_service.create_purpose.return_value = Purpose(
            id=25, description="Backend", project_id=1, is_proposed=False
        )
        res = self.client.post(
            "/api/1/projects/1/purposes",
            json={"description": "  Backend  "},
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["id"], 25)
        self.org_service.create_purpose.assert_awaited_once_with(
            project_id=1, description="Backend"
        )

    def test_manual_sprint_and_purpose_assignments_return_204(self):
        self.task_service.get_project_tasks.return_value = [
            SimpleNamespace(
                id=i, project_id=1, personal=False, sprint_id=None, purpose_id=None
            )
            for i in (1, 2, 3)
        ]
        self.org_service.get_project_sprints.return_value = [
            SimpleNamespace(id=11, project_id=1, is_proposed=False)
        ]
        self.org_service.get_project_purposes.return_value = [
            SimpleNamespace(id=21, project_id=1, is_proposed=False)
        ]
        res_sprint = self.client.post(
            "/api/1/projects/1/sprint-assignments",
            json={"sprint_id": 11, "task_ids": [1, 2]},
        )
        self.assertEqual(res_sprint.status_code, 204)
        self.assertEqual(
            [c.kwargs for c in self.task_service.update_task_sprint_id.call_args_list],
            [{"task_id": 1, "sprint_id": 11}, {"task_id": 2, "sprint_id": 11}],
        )

        res_purpose = self.client.post(
            "/api/1/projects/1/purpose-assignments",
            json={"purpose_id": 21, "task_ids": [3]},
        )
        self.assertEqual(res_purpose.status_code, 204)
        self.task_service.update_task_purpose_id.assert_awaited_once_with(
            task_id=3, purpose_id=21
        )

    def test_ai_sprint_proposal_generate_save_and_apply(self):
        proposed_sprint = Sprint(
            id=11,
            name="Sprint AI",
            description="Auto",
            start_date="2026-12-01",
            end_date="2026-12-08",
            project_id=1,
            is_proposed=True,
        )
        self.org_service.get_project_sprints.return_value = [proposed_sprint]
        self.org_service.get_proposal_assignments.return_value = [
            {"task_id": 10, "sprint_id": 11, "purpose_id": None}
        ]
        self.org_service.create_sprint_proposal.return_value = object()

        with (
            patch.object(organize_router, "GEMINI_API_KEYS", ["test-key"]),
            patch("app.routers.organize_router.genai.Client"),
        ):
            generated = self.client.post(
                "/api/1/projects/1/sprint-proposals",
                json={"expected_proposal": None},
            )
        self.assertEqual(generated.status_code, 200)
        self.assertEqual(generated.json()["remaining_task_count"], 1)
        self.assertEqual(
            generated.json()["proposal"]["assignments"],
            [{"task_id": 10, "sprint_key": "11"}],
        )

        saved = self.client.put(
            "/api/1/projects/1/sprint-proposals",
            json={
                "sprints": [
                    {
                        "sprint_key": "11",
                        "sprint_id": 11,
                        "name": "Sprint AI",
                        "description": "Auto",
                        "start_date": "2026-12-01",
                        "end_date": "2026-12-08",
                    }
                ],
                "assignments": [{"task_id": 10, "sprint_key": "11"}],
            },
        )
        self.assertEqual(saved.status_code, 200)
        # Re-saving the same draft does not rewrite unchanged rows.
        self.org_service.add_or_update_proposal.assert_not_awaited()

        applied = self.client.post(
            "/api/1/projects/1/sprint-proposals/p1/apply",
            json={"expected_revision": 1},
        )
        self.assertEqual(applied.status_code, 200)
        self.assertEqual(applied.json(), {"status": "persisted"})
        self.task_service.update_task_sprint_id.assert_awaited_with(
            task_id=10, sprint_id=11
        )
        self.org_service.update_sprint_proposed_status.assert_awaited_once_with(
            sprint_id=11, is_proposed=False
        )
        self.org_service.delete_proposal.assert_awaited_once_with(
            task_id=10, sprint=True, purpose=False
        )

    def test_ai_purpose_proposal_generate_save_and_apply(self):
        proposed_purpose = Purpose(
            id=21, description="Testing", project_id=1, is_proposed=True
        )
        self.org_service.get_project_purposes.return_value = [proposed_purpose]
        self.org_service.get_proposal_assignments.return_value = [
            {"task_id": 10, "sprint_id": None, "purpose_id": 21}
        ]
        self.org_service.create_purpose_proposal.return_value = object()

        with (
            patch.object(organize_router, "GEMINI_API_KEYS", ["test-key"]),
            patch("app.routers.organize_router.genai.Client"),
        ):
            generated = self.client.post(
                "/api/1/projects/1/purpose-proposals",
                json={"expected_proposal": None},
            )
        self.assertEqual(generated.status_code, 200)
        self.assertEqual(
            generated.json()["proposal"]["assignments"],
            [{"task_id": 10, "purpose_key": "21"}],
        )

        saved = self.client.put(
            "/api/1/projects/1/purpose-proposals",
            json={
                "purposes": [
                    {
                        "purpose_key": "21",
                        "purpose_id": 21,
                        "description": "Testing",
                    }
                ],
                "assignments": [{"task_id": 10, "purpose_key": "21"}],
            },
        )
        self.assertEqual(saved.status_code, 200)
        # Re-saving the same draft does not rewrite unchanged rows.
        self.org_service.add_or_update_proposal.assert_not_awaited()

        applied = self.client.post(
            "/api/1/projects/1/purpose-proposals/p1/apply",
            json={"expected_revision": 1},
        )
        self.assertEqual(applied.status_code, 200)
        self.assertEqual(applied.json(), {"status": "persisted"})
        self.task_service.update_task_purpose_id.assert_awaited_with(
            task_id=10, purpose_id=21
        )
        self.org_service.update_purpose_proposed_status.assert_awaited_once_with(
            purpose_id=21, is_proposed=False
        )
        self.org_service.delete_proposal.assert_awaited_once_with(
            task_id=10, sprint=False, purpose=True
        )

    def test_sprint_and_purpose_read_routes(self):
        self.org_service.get_project_sprints.return_value = [
            Sprint(
                id=11,
                name="Sprint 1",
                description=None,
                start_date="2026-12-01",
                end_date="2026-12-10",
                project_id=1,
                is_proposed=False,
            )
        ]
        self.org_service.get_project_purposes.return_value = [
            Purpose(id=21, description="Backend", project_id=1, is_proposed=False)
        ]

        sprints = self.client.get("/api/1/projects/1/sprints")
        sprint_ids = self.client.get("/api/1/projects/1/sprint-ids")
        purposes = self.client.get("/api/1/projects/1/purposes")
        purpose_ids = self.client.get("/api/1/projects/1/purpose-ids")

        self.assertEqual(sprints.status_code, 200)
        self.assertEqual(sprints.json()[0]["name"], "Sprint 1")
        self.assertEqual(sprint_ids.json(), [11])
        self.assertEqual(purposes.status_code, 200)
        self.assertEqual(purposes.json()[0]["description"], "Backend")
        self.assertEqual(purpose_ids.json(), [21])


class OrganizationServiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.backend = Mock()
        self.service = OrganizationService(backend=self.backend)
        self.service.database_services = Mock()
        self.service.external_services = Mock()

    async def test_require_manager_rejects_non_managers(self):
        self.service.database_services.projects.get_role.return_value = "Member"
        with self.assertRaises(OrganizationError) as exc:
            await self.service.require_manager(2, 1)
        self.assertEqual(exc.exception.status_code, 403)

        self.service.database_services.projects.get_role.return_value = "Manager"
        await self.service.require_manager(1, 1)

    async def test_unsprinted_and_unpurposed_tasks_filter_assigned_items(self):
        self.service.database_services.tasks.get_project_tasks.return_value = [
            SimpleNamespace(id=1, personal=False, sprint_id=None, purpose_id=5),
            SimpleNamespace(id=2, personal=False, sprint_id=4, purpose_id=None),
        ]
        unsprinted = await self.service.get_unsprinted_tasks(1)
        unpurposed = await self.service.get_unpurposed_tasks(1)
        self.assertEqual([t.id for t in unsprinted], [1])
        self.assertEqual([t.id for t in unpurposed], [2])

    async def test_create_sprint_and_purpose_proposals_persist_new_definitions(self):
        candidates = [
            SimpleNamespace(id=i, personal=False, sprint_id=None, purpose_id=None)
            for i in (10, 11)
        ]
        self.service.database_services.tasks.get_project_tasks.return_value = candidates
        self.backend.get_proposal_assignments.return_value = []
        self.service.external_services.gemini.sprint_propose.return_value = (
            GeneratedSprintProposals(
                proposals=[
                    GeneratedSprintProposal(
                        sprint=GeneratedSprint(
                            id=None,
                            name="Sprint AI",
                            description="Auto",
                            start_date="2026-12-01",
                            end_date="2026-12-08",
                        ),
                        task_ids=[10, 11],
                    )
                ]
            )
        )
        self.backend.create_sprint.return_value = Sprint(
            id=11,
            name="Sprint AI",
            description="Auto",
            start_date="2026-12-01",
            end_date="2026-12-08",
            project_id=1,
            is_proposed=True,
        )

        await self.service.create_sprint_proposal(
            client=Mock(),
            project_id=1,
            unsprinted_tasks=candidates,
            existing_sprints=[],
        )
        self.backend.create_sprint.assert_called_once()
        self.backend.add_or_update_proposal.assert_called_once_with(
            sprint_id=11, purpose_id=None, task_ids=[10, 11]
        )

        self.backend.add_or_update_proposal.reset_mock()
        self.service.external_services.gemini.purpose_propose.return_value = (
            GeneratedPurposeProposals(
                proposals=[
                    GeneratedPurposeProposal(
                        purpose=GeneratedPurpose(
                            id=None, description="Testing", project_id=1
                        ),
                        task_ids=[10],
                    )
                ]
            )
        )
        self.backend.create_purpose.return_value = Purpose(
            id=21, description="Testing", project_id=1, is_proposed=True
        )

        await self.service.create_purpose_proposal(
            client=Mock(),
            project_id=1,
            unpurposed_tasks=candidates,
            existing_purposes=[],
        )
        self.backend.create_purpose.assert_called_once()
        self.backend.add_or_update_proposal.assert_called_once_with(
            sprint_id=None, purpose_id=21, task_ids=[10]
        )


if __name__ == "__main__":
    unittest.main()
