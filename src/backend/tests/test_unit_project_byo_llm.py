"""BYO-LLM REST and runtime regression tests with fake provider and persistence."""

import os
import unittest
from contextlib import nullcontext
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from google.genai.errors import ClientError

from app.routers import project_ai_key_router
from app.routers.project_ai_run_routes import get_project_runs
from app.routers.summary_router import router as summary_router
from app.routers.task_router import router as task_router
from app.services.ai.key_crypto import KeyProtection
from app.services.ai.key_service import ProjectKeyService
from app.services.ai.project_runs import ProjectRuns, RunResult
from app.services.ai.provider import Attempt, Failure, GeminiProvider, classify
from app.services.ai.run_repository import CandidateKey, Claim, KeySnapshot, RunRepository
from app.services.organization.proposals import ProposalPlan
from app.services.organization.service import OrganizationService
from app.services.projects.ai_policy import shared_settings
from app.services.projects.repository import ProjectSettingsError
from app.utils.auth_token import create_access_token

NOW = datetime(2026, 1, 1, 12)
KEY = "test-protected-project-key-123456"


class ProjectKeyTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(
            os.environ,
            {
                "PROJECT_BYO_LLM_ENABLED": "true",
                "PROJECT_AI_KEY_ENCRYPTION_KEY": Fernet.generate_key().decode(),
                "PROJECT_AI_KEY_HMAC_KEY": "21" * 32,
            },
        )
        self.env.start()
        self.addCleanup(self.env.stop)
        self.repository = Mock()
        self.provider = Mock()
        self.provider.validate.return_value = Attempt(value=True)
        self.service = ProjectKeyService(self.repository, self.provider)
        app = FastAPI()
        app.include_router(project_ai_key_router.router, prefix="/api")
        app.dependency_overrides[project_ai_key_router.get_project_key_service] = (
            lambda: self.service
        )
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.headers = {"Authorization": f"Bearer {create_access_token(5)}"}
        self.collection = {
            "limits_unlocked": True,
            "keys": [{"id": 9, "key_hint": "test…3456"}],
        }

    def test_all_routes_preserve_wire_shape_and_encrypt_the_key(self):
        self.repository.add_key.return_value = self.collection
        self.repository.list_keys.return_value = self.collection
        path = "/api/5/projects/1/ai-keys"

        verdict = self.client.post(
            "/api/ai-keys/validate",
            params={"user_id": 5},
            headers=self.headers,
            json={"api_key": KEY},
        )
        self.assertEqual(
            verdict.json(), {"valid": True, "detail": "Google accepted this key."}
        )
        self.repository.add_key.assert_not_called()

        added = self.client.post(
            path, headers=self.headers, json={"api_key": f" {KEY} "}
        )
        self.assertEqual(added.status_code, 201)
        self.assertEqual(added.json(), self.collection)
        project, user, protected = self.repository.add_key.call_args.args
        self.assertEqual((project, user, protected.hint), (1, 5, "test…3456"))
        self.assertNotIn(KEY.encode(), protected.ciphertext)
        self.assertEqual(KeyProtection().reveal(protected.ciphertext), KEY)
        self.assertNotEqual(
            protected.fingerprint, KeyProtection().protect(2, KEY).fingerprint
        )
        listed = self.client.get(path, headers=self.headers)
        self.assertEqual(listed.headers["Cache-Control"], "no-store")
        self.assertEqual(listed.json(), self.collection)
        removed = self.client.delete(f"{path}/9", headers=self.headers)
        self.assertEqual(removed.status_code, 204)
        self.assertEqual(removed.content, b"")
        self.repository.delete_key.assert_called_once_with(1, 5, 9)

    def test_malformed_never_echoes_the_body_and_demo_bearer_is_rejected(self):
        path = "/api/ai-keys/validate"
        malformed = self.client.post(
            path,
            params={"user_id": 5},
            headers=self.headers,
            json={"unexpected": KEY},
        )
        self.assertEqual(malformed.status_code, 422)
        self.assertEqual(malformed.json()["code"], "api_key_malformed")
        self.assertNotIn(KEY, malformed.text)
        auth = self.client.post(
            path,
            params={"user_id": 5},
            headers={"Authorization": "Bearer sprint-demo-user-5"},
            json={"api_key": KEY},
        )
        self.assertEqual(auth.status_code, 401)
        self.provider.validate.assert_not_called()

    def test_manager_denial_precedes_provider_calls(self):
        self.repository.require_manager.side_effect = ProjectSettingsError(403, "Manager access required.")
        response = self.client.post("/api/5/projects/1/ai-keys", headers=self.headers, json={"api_key": KEY})
        self.assertEqual(response.status_code, 403)
        self.provider.validate.assert_not_called()

    def test_path_user_must_match_the_token_user(self):
        response = self.client.get("/api/6/projects/1/ai-keys", headers=self.headers)
        self.assertEqual(response.status_code, 403)
        self.repository.list_keys.assert_not_called()

    def test_duplicate_and_key_limit_preserve_machine_codes(self):
        for code in ("api_key_duplicate", "api_key_limit"):
            with self.subTest(code=code):
                self.repository.add_key.side_effect = ProjectSettingsError(409, "Cannot add key.", code=code)
                response = self.client.post("/api/5/projects/1/ai-keys", headers=self.headers, json={"api_key": KEY})
                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.json()["code"], code)

    def test_feature_off_keeps_storage_unavailable(self):
        with patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "false"}):
            self.assertEqual(self.client.get("/api/5/projects/1/ai-keys", headers=self.headers).status_code, 503)
        self.repository.list_keys.assert_not_called()


class ManualRoutesTests(unittest.TestCase):
    def test_both_routes_keep_success_shape_and_surface_wait(self):
        app = FastAPI()
        app.include_router(summary_router, prefix="/api")
        app.include_router(task_router, prefix="/api")
        runs = Mock()
        runs.now.return_value = NOW

        async def wait(*args, **kwargs):
            return RunResult("idle", "Cooldown.", "cooldown", NOW + timedelta(seconds=90))

        runs.run = wait
        app.dependency_overrides[get_project_runs] = lambda: runs
        headers = {"Authorization": f"Bearer {create_access_token(5)}"}
        with TestClient(app) as client, patch.dict(os.environ, {"PROJECT_BYO_LLM_ENABLED": "true"}):
            for endpoint in ("summarize", "extracted-tasks"):
                path = f"/api/5/projects/1/{endpoint}"
                response = client.post(path, headers=headers)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["reason"], "cooldown")
                self.assertEqual(response.headers["Retry-After"], "90")
                forged = client.post(path.replace("/5/", "/6/"), headers=headers)
                self.assertEqual(forged.status_code, 403)


class RunTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.repository = Mock()
        self.repository.claim.return_value = Claim(
            "processing", "lease", server_id="-123", platform="Telegram", message_limit=60,
        )
        self.repository.keys.return_value = KeySnapshot(True, 1, [CandidateKey(10, b"own")], {})
        self.repository.key_revision_matches.return_value = True
        self.repository.shared_gate.return_value = (True, None)
        self.repository.finish.return_value = None
        self.provider = Mock()
        self.provider.generate.return_value = Attempt(value=SimpleNamespace(text="Summary."))
        self.source = Mock()
        self.source.get_telegram_ai_messages.return_value = [
            {"id": i, "timestamp": "2026-01-01T11:00:00", "content": f"message {i}"}
            for i in range(1, 80)
        ]
        self.runs = ProjectRuns(
            self.repository, self.provider, clock=lambda: NOW,
            message_source=lambda: self.source,
            key_protection=lambda: SimpleNamespace(reveal=lambda value: value.decode()),
            models=["m1", "m2"], shared_keys=["shared"],
        )

    def proposal_plan(self, kind):
        service = AsyncMock()
        task = SimpleNamespace(id=7, project_id=1, personal=False, sprint_id=None, purpose_id=None)
        group = SimpleNamespace(id=8, project_id=1)
        return ProposalPlan(1, kind, service, Mock(), {8: group}, {7: task}, {}, set(), set())

    async def test_proposals_use_project_keys_without_chat_or_checkpoints(self):
        for kind in ("sprint", "purpose"):
            plan = self.proposal_plan(kind)
            group = plan.targets[8]
            result = SimpleNamespace(proposals=[SimpleNamespace(task_ids=[7], **{kind: group})])
            self.provider.generate.side_effect = [
                Attempt(failure=Failure.QUOTA), Attempt(value=result)
            ]
            outcome = await self.runs.run_proposal(plan, user_id=5)
            self.assertEqual(outcome.status, "completed")
            self.assertEqual(self.provider.generate.call_args.args, (
                "own", "m2", kind, plan.remaining(),
                [group] if kind == "purpose" else [], [group] if kind == "sprint" else [],
            ))
            save = getattr(plan.service, f"save_{kind}_proposal")
            save.assert_awaited_once_with(1, plan.remaining(), [group], result)
            self.assertEqual(self.repository.finish.call_args.kwargs["key_id"], 10)
        self.repository.shared_gate.assert_not_called()
        self.repository.commit_batch.assert_not_called()
        self.source.get_telegram_ai_messages.assert_not_called()
        self.source.get_discord_ai_messages.assert_not_called()

    async def test_proposal_quota_rechecks_shared_limits_before_fallback(self):
        plan = self.proposal_plan("purpose")
        self.provider.generate.return_value = Attempt(failure=Failure.QUOTA)
        self.repository.shared_gate.return_value = (True, NOW + timedelta(minutes=20))
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.reason, "cooldown")
        self.assertEqual(self.provider.generate.call_count, 2)
        plan.service.save_purpose_proposal.assert_not_awaited()
        self.repository.shared_gate.return_value = (True, None)
        result = SimpleNamespace(proposals=[SimpleNamespace(task_ids=[7], purpose=plan.targets[8])])
        self.provider.generate.side_effect = [
            Attempt(failure=Failure.QUOTA), Attempt(failure=Failure.QUOTA), Attempt(value=result)
        ]
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.status, "completed")
        self.assertEqual(self.provider.generate.call_args.args[0], "shared")
        plan.service.save_purpose_proposal.assert_awaited_once()
        self.assertIsNone(self.repository.finish.call_args.kwargs["key_id"])

    async def test_proposal_handles_missing_keys_and_rejected_keys_differently(self):
        plan = self.proposal_plan("purpose")
        self.provider.generate.return_value = Attempt(failure=Failure.CREDENTIAL)
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.reason, "ai_key_rejected")
        self.repository.shared_gate.assert_not_called()
        plan.service.save_purpose_proposal.assert_not_awaited()

        self.repository.keys.return_value = KeySnapshot(False, 2, [], {})
        result = SimpleNamespace(proposals=[SimpleNamespace(task_ids=[7], purpose=plan.targets[8])])
        self.provider.generate.return_value = Attempt(value=result)
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.status, "completed")
        self.assertEqual(self.provider.generate.call_args.args[0], "shared")
        plan.service.save_purpose_proposal.assert_awaited_once()

    async def test_proposal_rejects_invalid_results_and_changed_keys_before_writes(self):
        plan = self.proposal_plan("sprint")
        group = plan.targets[8]
        valid = SimpleNamespace(task_ids=[7], sprint=group)
        self.provider.generate.return_value = Attempt(value=SimpleNamespace(
            proposals=[valid, SimpleNamespace(task_ids=[99], sprint=group)]
        ))
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.reason, "invalid_output")
        self.provider.generate.return_value = Attempt(value=SimpleNamespace(proposals=[valid]))
        self.repository.key_revision_matches.side_effect = [True, False]
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.reason, "ai_keys_changed")
        self.repository.shared_gate.assert_not_called()
        self.assertEqual(self.repository.finish.call_count, 2)
        plan.service.save_sprint_proposal.assert_not_awaited()

    async def test_proposal_skips_keys_in_cooldown_and_rejects_foreign_groups(self):
        plan = self.proposal_plan("purpose")
        self.repository.keys.return_value = KeySnapshot(
            True, 1, [CandidateKey(10, b"limited"), CandidateKey(11, b"available")],
            {(10, model): NOW + timedelta(minutes=5) for model in ("m1", "m2")},
        )
        foreign = SimpleNamespace(id=8, project_id=2)
        self.provider.generate.return_value = Attempt(value=SimpleNamespace(
            proposals=[SimpleNamespace(task_ids=[7], purpose=foreign)]
        ))
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual(outcome.reason, "invalid_output")
        self.provider.generate.assert_called_once_with(
            "available", "m1", "purpose", plan.remaining(), [plan.targets[8]], []
        )
        self.repository.shared_gate.assert_not_called()
        self.repository.finish.assert_called_once()
        plan.service.save_purpose_proposal.assert_not_awaited()

    async def test_proposal_rejects_duplicates_and_invalid_new_groups_before_saving(self):
        plan = self.proposal_plan("sprint")
        valid = SimpleNamespace(task_ids=[7], sprint=plan.targets[8])
        bad_dates = SimpleNamespace(
            id=None, project_id=1, name="Sprint", start_date="2027-01-08", end_date="2027-01-01"
        )
        for proposals in ([], [valid, valid], [SimpleNamespace(task_ids=[7], sprint=bad_dates)]):
            with self.subTest(proposals=proposals):
                self.provider.generate.return_value = Attempt(value=SimpleNamespace(proposals=proposals))
                result = await self.runs.run_proposal(plan, user_id=5)
                self.assertEqual(result.reason, "invalid_output")
                self.assertEqual(self.repository.finish.call_args.kwargs["called_at"], NOW)
        plan.service.save_sprint_proposal.assert_not_awaited()
        self.repository.shared_gate.assert_not_called()

    async def test_proposal_releases_lease_when_saving_fails_without_retrying_ai(self):
        plan = self.proposal_plan("sprint")
        plan.service.save_sprint_proposal.side_effect = RuntimeError("Storage failed")
        self.provider.generate.return_value = Attempt(value=SimpleNamespace(
            proposals=[SimpleNamespace(task_ids=[7], sprint=plan.targets[8])]
        ))
        outcome = await self.runs.run_proposal(plan, user_id=5)
        self.assertEqual((outcome.status, outcome.reason), ("failed", "ai_run_failed"))
        self.provider.generate.assert_called_once()
        self.repository.shared_gate.assert_not_called()
        self.repository.finish.assert_called_once()
        self.assertEqual(self.repository.finish.call_args.args[:4], (1, "sprint", "lease", "failed"))
        self.assertEqual(self.repository.finish.call_args.kwargs["called_at"], NOW)

    async def test_wait_never_fetches_messages_or_calls_a_provider(self):
        self.repository.claim.return_value = Claim("idle", retry_at=NOW, reason="cooldown")
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.reason, "cooldown")
        self.source.get_telegram_ai_messages.assert_not_called()
        self.provider.generate.assert_not_called()

    async def test_no_project_key_uses_shared_and_caps_total_messages(self):
        self.repository.keys.return_value = KeySnapshot(False, 1, [], {})
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.status, "completed")
        self.assertEqual([call.args[0] for call in self.provider.generate.call_args_list], ["shared", "shared"])
        self.assertEqual([len(call.args[3]) for call in self.provider.generate.call_args_list], [50, 10])
        self.assertEqual([call.args[4][1] for call in self.repository.commit_batch.call_args_list], [50, 60])

    async def test_model_quota_rotates_and_success_keeps_byo(self):
        self.source.get_telegram_ai_messages.return_value = self.source.get_telegram_ai_messages.return_value[:1]
        self.provider.generate.side_effect = [
            Attempt(failure=Failure.QUOTA, retry_seconds=17),
            Attempt(value=SimpleNamespace(text="Result on model 2")),
        ]
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.status, "completed")
        self.assertEqual([call.args[1] for call in self.provider.generate.call_args_list], ["m1", "m2"])
        self.repository.shared_gate.assert_not_called()
        self.assertEqual(self.repository.record_quota.call_args.args[4], NOW + timedelta(seconds=17))

    async def test_quota_after_first_batch_resumes_only_the_unfinished_batch(self):
        success = Attempt(value=SimpleNamespace(text="Result"))
        self.provider.generate.side_effect = [success, Attempt(failure=Failure.QUOTA), Attempt(failure=Failure.QUOTA), success]
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.status, "completed")
        self.assertEqual([call.args[0] for call in self.provider.generate.call_args_list], ["own", "own", "own", "shared"])
        self.assertEqual(self.provider.generate.call_args.args[3][0]["id"], 51)
        self.assertEqual([call.args[3] for call in self.repository.commit_batch.call_args_list], [10, None])

    async def test_shared_recheck_can_wait_without_committing_the_failed_batch(self):
        self.provider.generate.return_value = Attempt(failure=Failure.QUOTA)
        self.repository.shared_gate.return_value = (True, NOW + timedelta(minutes=20))
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual((result.status, result.reason), ("idle", "cooldown"))
        self.repository.commit_batch.assert_not_called()
        self.assertEqual(self.provider.generate.call_count, 2)

    async def test_mixed_failures_and_revocation_do_not_reset_policy(self):
        for outcomes, reason in (
            ([Attempt(failure=Failure.QUOTA), Attempt(failure=Failure.TEMPORARY)], "ai_provider_failed"),
            ([Attempt(failure=Failure.CREDENTIAL)], "ai_key_rejected"),
        ):
            with self.subTest(reason=reason):
                self.provider.generate.side_effect = outcomes
                result = await self.runs.run(1, "summary", user_id=5)
                self.assertEqual((result.status, result.reason), ("failed", reason))
        self.repository.shared_gate.assert_not_called()
        self.repository.commit_batch.assert_not_called()

    async def test_key_added_between_shared_batches_gets_tried_without_another_reset(self):
        self.repository.keys.side_effect = [
            KeySnapshot(False, 1, [], {}),
            KeySnapshot(True, 2, [CandidateKey(10, b"own")], {}),
        ]
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.status, "completed")
        self.assertEqual([call.args[0] for call in self.provider.generate.call_args_list], ["shared", "own"])
        self.repository.shared_gate.assert_called_once()

    async def test_models_on_revoked_key_do_not_prevent_quota_fallback_from_remaining_key(self):
        self.source.get_telegram_ai_messages.return_value = self.source.get_telegram_ai_messages.return_value[:1]
        self.repository.keys.return_value = KeySnapshot(
            True, 1, [CandidateKey(10, b"revoked"), CandidateKey(11, b"other")], {}
        )
        self.provider.generate.side_effect = [
            Attempt(failure=Failure.TEMPORARY),
            Attempt(failure=Failure.CREDENTIAL),
            Attempt(failure=Failure.QUOTA),
            Attempt(failure=Failure.QUOTA),
            Attempt(value=SimpleNamespace(text="Shared result.")),
        ]
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.status, "completed")
        self.repository.shared_gate.assert_called_once()
        self.assertEqual(self.provider.generate.call_args.args[0], "shared")

    async def test_extraction_stores_candidates_and_advances_on_valid_empty_result(self):
        self.source.get_telegram_ai_messages.return_value = self.source.get_telegram_ai_messages.return_value[:60]
        task = Mock()
        self.provider.generate.side_effect = [
            Attempt(value=SimpleNamespace(tasks=[task], no_task_reason=None)),
            Attempt(value=SimpleNamespace(tasks=[], no_task_reason="No actionable changes")),
        ]
        cursor = Mock()
        self.repository.commit_batch.side_effect = (
            lambda project_id, kind, token, key_id, position, save, now: save(cursor)
        )
        backend = Mock()
        backend.get_project_purposes.return_value = [SimpleNamespace(description="Purpose")]
        backend.get_project_sprints.return_value = [SimpleNamespace(name="Sprint")]
        with (
            patch("app.services.ai.project_runs.OrganizationService", return_value=OrganizationService(backend=backend)),
            patch("app.services.ai.project_runs.ExtractionRepository") as extraction,
        ):
            result = await self.runs.run(1, "extract", user_id=5)

        self.assertEqual(result.status, "completed")
        extraction.return_value.insert_candidate.assert_called_once_with(cursor, task, 1)
        self.assertEqual([call.args[4][1] for call in self.repository.commit_batch.call_args_list], [50, 60])
        self.assertTrue(self.source.get_telegram_ai_messages.call_args.kwargs["with_attachments"])

    async def test_extraction_uses_organization_service_for_context(self):
        self.source.get_telegram_ai_messages.return_value = self.source.get_telegram_ai_messages.return_value[:1]
        self.provider.generate.return_value = Attempt(
            value=SimpleNamespace(tasks=[], no_task_reason="No actionable changes")
        )
        backend = Mock()
        backend.get_project_purposes.return_value = [SimpleNamespace(description="Purpose")]
        backend.get_project_sprints.return_value = [SimpleNamespace(name="Sprint")]
        organization = OrganizationService(backend=backend)
        with patch("app.services.ai.project_runs.OrganizationService", return_value=organization):
            result = await self.runs.run(1, "extract", user_id=5)

        self.assertEqual(result.status, "completed")
        backend.get_project_purposes.assert_called_once_with(1)
        backend.get_project_sprints.assert_called_once_with(1)
        self.assertEqual(self.provider.generate.call_args.args[4:], (["Purpose"], ["Sprint"]))

    async def test_recovery_uses_the_saved_key_on_a_real_batch(self):
        self.repository.keys.return_value = KeySnapshot(False, 1, [CandidateKey(10, b"own")], {})
        result = await self.runs.run(1, "summary", user_id=5)
        self.assertEqual(result.status, "completed")
        self.assertEqual(self.repository.commit_batch.call_args.args[3], 10)
        self.repository.shared_gate.assert_not_called()


class SharedGateTests(unittest.TestCase):
    def setUp(self):
        self.repository = RunRepository()
        self.cursor = Mock()
        connection = Mock()
        connection.cursor.return_value = self.cursor
        self.repository.settings_connection = Mock(return_value=nullcontext(connection))
        self.repository.reset_ai_policy = Mock()
        self.row = {
            "ai_run_token": "lease",
            "ai_run_expires_at": NOW + timedelta(minutes=2),
            "ai_key_revision": 7,
            "ai_limits_unlocked": True,
            "llm_cooldown_minutes": 5,
            "last_llm_run_at": NOW - timedelta(minutes=10),
        }

    def test_performance_review_uses_member_access_and_no_chat_state(self):
        self.repository._take_row = Mock(return_value={
            **self.row, "ai_run_called_at": None, "ai_run_token": None,
        })
        self.repository._require_project_manager = Mock()
        self.cursor.fetchone.return_value = None
        with self.assertRaises(ProjectSettingsError) as denied:
            self.repository.claim(1, "performance_review", NOW, user_id=5)
        self.assertEqual(denied.exception.status_code, 403)
        self.cursor.fetchone.return_value = (1,)
        claim = self.repository.claim(1, "performance_review", NOW, user_id=5)
        self.assertIsNotNone(claim.token)
        self.repository._require_project_manager.assert_not_called()
        self.repository._take_row.return_value["ai_run_token"] = claim.token
        self.repository.finish(1, "performance_review", claim.token, "completed", NOW, called_at=NOW)
        self.assertEqual(self.cursor.execute.call_args.args[1:], (NOW, 1))

    def test_manual_proposal_uses_only_project_lease_and_cooldown(self):
        self.repository._take_row = Mock(return_value={**self.row, "ai_run_called_at": None})
        self.repository._require_project_manager = Mock()
        busy = self.repository.claim(1, "sprint", NOW, user_id=5)
        self.assertEqual(busy.reason, "busy")
        self.cursor.execute.assert_not_called()
        self.repository._take_row.return_value["ai_run_token"] = None
        claim = self.repository.claim(1, "purpose", NOW, user_id=5)
        self.repository._require_project_manager.assert_called_with(self.cursor, 1, 5)
        self.repository._take_row.return_value["ai_run_token"] = claim.token
        self.repository.finish(1, "purpose", claim.token, "completed", NOW, called_at=NOW, key_id=10)
        for call in self.cursor.execute.call_args_list:
            sql = call.args[0]
            self.assertNotIn("summar", sql)
            self.assertNotIn("extract", sql)
        self.assertEqual(self.cursor.execute.call_args.args[1:], (NOW, 1))

    def test_manual_operations_share_the_project_cooldown(self):
        self.repository._take_row = Mock(return_value={
            **self.row, "ai_run_called_at": None, "ai_run_token": None, "last_llm_run_at": NOW,
        })
        self.repository._require_project_manager = Mock()
        self.cursor.fetchone.return_value = (1,)
        for kind in ("sprint", "purpose", "performance_review"):
            with self.subTest(kind=kind):
                claim = self.repository.claim(1, kind, NOW + timedelta(minutes=1), user_id=5)
                self.assertIsNone(claim.token)
                self.assertEqual(claim.reason, "cooldown")
                self.assertEqual(claim.retry_at, NOW + timedelta(minutes=5))
        self.assertFalse(any("UPDATE" in call.args[0] for call in self.cursor.execute.call_args_list))

    def test_recheck_uses_new_cooldown_and_does_not_reserve_early_dispatch(self):
        self.repository._take_row = Mock(side_effect=[
            self.row, {**self.row, "ai_limits_unlocked": False, "llm_cooldown_minutes": 30},
        ])
        decision = self.repository.shared_gate(1, "lease", 7, NOW, reserve_dispatch=True)
        self.assertEqual(decision, (True, NOW + timedelta(minutes=20)))
        self.repository.reset_ai_policy.assert_called_once_with(self.cursor, 1)
        self.cursor.execute.assert_not_called()

    def test_stale_key_revision_cannot_reset_or_reserve_shared_dispatch(self):
        self.repository._take_row = Mock(return_value=self.row)
        self.assertEqual(
            self.repository.shared_gate(1, "lease", 6, NOW, reserve_dispatch=True), (False, None)
        )
        self.repository.reset_ai_policy.assert_not_called()
        self.cursor.execute.assert_not_called()


class PolicyTests(unittest.TestCase):
    def test_proposal_provider_preserves_quota_and_invalid_output_classification(self):
        provider = GeminiProvider()
        with patch.object(provider, "_client") as factory:
            client = factory.return_value.__enter__.return_value
            generate = client.models.generate_content
            generate.side_effect = ClientError(429, {"error": {"details": [{"retryDelay": "12s"}]}})
            result = provider.generate(KEY, "m1", "sprint", [], [], [])
            self.assertEqual(result, Attempt(failure=Failure.QUOTA, retry_seconds=12))
            generate.side_effect = None
            generate.return_value.text = "not JSON"
            result = provider.generate(KEY, "m1", "purpose", [], [], [])
            self.assertEqual(result.failure, Failure.INVALID_OUTPUT)
            self.assertEqual(generate.call_count, 2)

    def test_defaults_keep_allowed_cadences_and_cap_the_reset_cooldown(self):
        for enabled, interval, expected in ((True, 30, 30), (True, 45, 45), (False, 45, 60)):
            with self.subTest(interval=interval, enabled=enabled):
                reset = shared_settings({
                    "auto_summary_enabled": enabled, "auto_summary_interval_minutes": interval,
                    "auto_extract_enabled": False, "auto_extract_interval_minutes": 5,
                    "llm_cooldown_minutes": 5, "max_messages_per_llm_run": 201,
                })
                self.assertEqual(reset["auto_summary_interval_minutes"], interval)
                self.assertEqual(reset["auto_extract_interval_minutes"], 60)
                self.assertEqual(reset["llm_cooldown_minutes"], expected)
                self.assertEqual(reset["max_messages_per_llm_run"], 200)

    def test_conflicting_extraction_output_cannot_be_treated_as_a_completed_batch(self):
        provider = GeminiProvider()
        with patch.object(provider, "_client"), patch("app.services.ai.provider.GeminiService") as service:
            service.return_value.extract_task.return_value = SimpleNamespace(
                tasks=[Mock()], no_task_reason="Nothing extracted"
            )
            result = provider.generate(KEY, "m1", "extract", [], [], [])
        self.assertEqual(result.failure, Failure.INVALID_OUTPUT)

    def test_google_structured_errors_preserve_quota_delay_and_identify_invalid_keys(self):
        quota = ClientError(429, {"error": {"details": [{"retryDelay": "8.3s"}]}})
        self.assertEqual(classify(quota), Attempt(failure=Failure.QUOTA, retry_seconds=9))
        rejected = ClientError(400, {"error": {"details": [{"reason": "API_KEY_INVALID"}]}})
        self.assertEqual(classify(rejected).failure, Failure.CREDENTIAL)


if __name__ == "__main__":
    unittest.main()
