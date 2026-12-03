"""REST tests with in-memory integration doubles; no bots, LLM, or database needed."""

import copy
import os
import unittest
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.summary_router import get_summary_service, router
from app.services.summaries.repository import (
    ProjectSummary,
    SummaryError,
    SummaryRepository,
    utc,
)
from app.services.summaries.service import GeneratedSummary, SummaryService


NOW = datetime(2026, 11, 13, 12, 30, 0, 123456, tzinfo=timezone.utc)


class MemoryRepository:
    def __init__(self):
        self.project = ProjectSummary(1, "server-1", "Discord", NOW - timedelta(hours=1), "Old summary")
        self.saves = []
        self.history = [
            {"id": 1, "project_id": 1, "checkpoint": NOW - timedelta(hours=2), "summary": "Old summary 1"},
            {"id": 2, "project_id": 1, "checkpoint": NOW - timedelta(hours=1), "summary": "Old summary"},
        ]
        self.busy = False
        self.closed = False

    @contextmanager
    def connection(self):
        try:
            yield self
        finally:
            self.closed = True

    @contextmanager
    def locked(self, conn, project_id):
        if self.busy:
            raise SummaryError(409, "A summary is already running for this project.")
        self.busy = True
        try:
            yield
        finally:
            self.busy = False

    def get_project(self, conn, project_id):
        if project_id != 1:
            raise SummaryError(404, "Project not found.")
        return copy.copy(self.project)

    def save(self, conn, project_id, text, checkpoint):
        self.saves.append((project_id, text, checkpoint))
        self.project.summary = text
        self.project.checkpoint = checkpoint
        new_id = len(self.history) + 1
        self.history.append({"id": new_id, "project_id": project_id, "checkpoint": checkpoint, "summary": text})

    def save_min_time(self, conn, project_id, min_time_minutes):
        self.project.auto_summary_interval_minutes = min_time_minutes

    def get_checkpoints(self, conn, project_id):
        if project_id != 1:
            raise SummaryError(404, "Project not found.")
        rows = sorted(
            [h for h in self.history if h["project_id"] == project_id],
            key=lambda h: (h["checkpoint"], h["id"])
        )
        return [
            {**r, "is_latest": idx == len(rows) - 1}
            for idx, r in enumerate(rows)
        ]


class SummaryApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {
            "SUMMARY_MIN_NEW_MESSAGES": "10",
            "SUMMARY_COOLDOWN_MINUTES": "30",
            "SUMMARY_MAX_MESSAGES": "1000",
        })
        self.env.start()
        self.addCleanup(self.env.stop)
        self.repo = MemoryRepository()
        self.source = Mock()
        self.source.fetch.return_value = [
            {"id": str(i), "content": f"message {i}", "timestamp": NOW.isoformat()}
            for i in range(10)
        ]
        self.generator = Mock()
        self.generator.generate.return_value = GeneratedSummary("Updated summary", "test-model", 42)
        self.service = SummaryService(self.repo, self.source, self.generator, lambda: NOW)
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_summary_service] = lambda: self.service
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_service_defaults_to_summary_repository(self):
        service = SummaryService()

        self.assertIsInstance(service.backend, SummaryRepository)

    def post(self, **kwargs):
        return self.client.post("/api/projects/1/summarize", **kwargs)

    def assert_unchanged(self):
        self.assertEqual(self.repo.project.summary, "Old summary")
        self.assertEqual(self.repo.project.checkpoint, NOW - timedelta(hours=1))
        self.assertEqual(self.repo.saves, [])

    def test_read_cached_summary_does_not_fetch_or_generate(self):
        response = self.client.get("/api/projects/1/summary")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["summary"], "Old summary")
        self.assertEqual(response.json()["reason"], "cached")
        self.assertFalse(response.json()["is_new"])
        self.source.fetch.assert_not_called()
        self.generator.generate.assert_not_called()
        self.assert_unchanged()

    def test_read_project_without_summary(self):
        self.repo.project.summary = None
        self.repo.project.checkpoint = None
        response = self.client.get("/api/projects/1/summary")
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["summary"])
        self.assertIsNone(response.json()["latest_summarization_time"])

    def test_get_checkpoints_returns_chronological_list(self):
        response = self.client.get("/api/projects/1/summary/checkpoints")
        self.assertEqual(response.status_code, 200)
        checkpoints = response.json()
        self.assertIsInstance(checkpoints, list)
        self.assertEqual(len(checkpoints), 2)
        self.assertEqual(checkpoints[0]["id"], 1)
        self.assertEqual(checkpoints[0]["summary"], "Old summary 1")
        self.assertFalse(checkpoints[0]["is_latest"])
        self.assertEqual(checkpoints[1]["id"], 2)
        self.assertEqual(checkpoints[1]["summary"], "Old summary")
        self.assertTrue(checkpoints[1]["is_latest"])

    def test_get_checkpoints_for_nonexistent_project_returns_404(self):
        response = self.client.get("/api/projects/999/summary/checkpoints")
        self.assertEqual(response.status_code, 404)

    def test_generate_and_persist_with_no_request_body(self):
        response = self.post()
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["summary"], "Updated summary")
        self.assertTrue(data["is_new"])
        self.assertEqual(data["new_messages_count"], 10)
        self.assertEqual(data["tokens_used"], 42)
        self.assertEqual(data["model"], "test-model")
        self.assertEqual(data["reason"], "generated")
        self.assertEqual(len(self.repo.saves), 1)
        self.assertEqual(self.repo.saves[0][2], NOW.replace(microsecond=0))
        self.generator.generate.assert_called_once_with("Old summary", self.source.fetch.return_value, "concise")
        self.assertTrue(self.repo.closed)
        self.assertFalse(self.repo.busy)

    def test_depth_forwarded_to_generator(self):
        response = self.post(json={"depth": "detailed"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.generator.generate.call_args.args[2], "detailed")

    def test_generated_summary_is_available_from_read_endpoint(self):
        self.assertEqual(self.post().status_code, 200)
        response = self.client.get("/api/projects/1/summary")
        self.assertEqual(response.json()["summary"], "Updated summary")
        self.assertEqual(response.json()["reason"], "cached")
        self.assertFalse(response.json()["is_new"])
        self.generator.generate.assert_called_once()

    def test_no_delta_uses_cache_without_consuming_tokens(self):
        self.source.fetch.return_value = []
        response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["reason"], "up_to_date")
        self.assertFalse(response.json()["is_new"])
        self.generator.generate.assert_not_called()
        self.assert_unchanged()

    def test_too_few_messages_preserves_buffer(self):
        self.source.fetch.return_value = self.source.fetch.return_value[:9]
        response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["reason"], "insufficient_messages")
        self.assertEqual(response.json()["new_messages_count"], 9)
        self.generator.generate.assert_not_called()
        self.assert_unchanged()

    def test_cooldown_returns_retry_after(self):
        self.repo.project.checkpoint = NOW.replace(microsecond=0) - timedelta(minutes=5)
        response = self.post()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["retry-after"], "1500")
        self.assertEqual(self.repo.saves, [])
        self.generator.generate.assert_not_called()

    def test_both_llm_and_auto_summary_cooldowns_must_be_clear(self):
        # 1. auto_summary_interval_minutes still in cooldown -> 429
        self.repo.project.checkpoint = NOW.replace(microsecond=0) - timedelta(minutes=60)
        self.repo.project.llm_cooldown_minutes = 30
        self.repo.project.auto_summary_interval_minutes = 120
        res1 = self.post()
        self.assertEqual(res1.status_code, 429)
        self.assertEqual(res1.headers["retry-after"], "3600")

        # 2. auto_summary clear, but recent extraction puts llm_cooldown_minutes in cooldown -> 429
        self.repo.project.checkpoint = NOW.replace(microsecond=0) - timedelta(minutes=180)
        self.repo.project.last_extraction_time = NOW.replace(microsecond=0) - timedelta(minutes=10)
        res2 = self.post()
        self.assertEqual(res2.status_code, 429)
        self.assertEqual(res2.headers["retry-after"], "1200")

        # 3. Both clear -> 200
        self.repo.project.last_extraction_time = NOW.replace(microsecond=0) - timedelta(minutes=45)
        res3 = self.post()
        self.assertEqual(res3.status_code, 200)

    def test_no_delta_during_cooldown_still_returns_cache(self):
        self.repo.project.checkpoint = NOW
        self.source.fetch.return_value = []
        self.assertEqual(self.post().status_code, 200)

    def test_conflicting_summary_returns_409(self):
        self.repo.busy = True
        self.assertEqual(self.post().status_code, 409)
        self.source.fetch.assert_not_called()
        self.assert_unchanged()

    def test_source_errors_preserve_checkpoint_and_release_lock(self):
        self.source.fetch.side_effect = SummaryError(502, "Source unavailable.")
        self.assertEqual(self.post().status_code, 502)
        self.generator.generate.assert_not_called()
        self.assert_unchanged()
        self.assertFalse(self.repo.busy)
        self.assertTrue(self.repo.closed)

    def test_provider_errors_preserve_checkpoint(self):
        for status in (429, 502, 503, 504):
            with self.subTest(status=status):
                self.generator.generate.side_effect = SummaryError(status, "Provider unavailable.")
                self.assertEqual(self.post().status_code, status)
                self.assert_unchanged()

    def test_empty_provider_output_is_rejected(self):
        self.generator.generate.return_value = GeneratedSummary("   ", "test-model")
        self.assertEqual(self.post().status_code, 502)
        self.assert_unchanged()

    def test_unexpected_error_is_not_exposed(self):
        self.generator.generate.side_effect = RuntimeError("private connection string")
        with self.assertLogs("app.routers.summary_router", level="ERROR"):
            response = self.post()
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("private connection string", response.text)
        self.assert_unchanged()

    def test_window_limit_does_not_silently_skip_messages(self):
        with patch.dict(os.environ, {"SUMMARY_MAX_MESSAGES": "4"}):
            response = self.post()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["reason"], "generated")
        self.assertEqual(body["new_messages_count"], 10)
        # 10 messages with batch size 4 -> 3 incremental runs (4 + 4 + 2)
        self.assertEqual(self.generator.generate.call_count, 3)
        self.assertEqual(len(self.repo.saves), 3)

    def test_missing_integrations_return_503(self):
        self.service.source = None
        self.assertEqual(self.post().status_code, 503)
        self.service.source = self.source
        self.service.llm = None
        self.assertEqual(self.post().status_code, 503)
        self.assert_unchanged()

    def test_first_summary_receives_no_previous_context(self):
        self.repo.project.summary = None
        self.repo.project.checkpoint = None
        self.assertEqual(self.post().status_code, 200)
        self.assertIsNone(self.generator.generate.call_args.args[0])

    def test_unknown_project_returns_404_for_both_routes(self):
        self.assertEqual(self.client.get("/api/projects/2/summary").status_code, 404)
        self.assertEqual(self.client.post("/api/projects/2/summarize").status_code, 404)

    def test_invalid_ids_are_rejected(self):
        for project_id in ("abc", "0", "-1", "2147483648"):
            self.assertEqual(self.client.post(f"/api/projects/{project_id}/summarize").status_code, 422)

    def test_invalid_body_is_rejected_before_invoking_provider(self):
        for body in ({"depth": "unknown"}, {"depth": 1}, {"scope": "24h"}, {"messages": []}):
            with self.subTest(body=body):
                self.assertEqual(self.post(json=body).status_code, 422)
        self.source.fetch.assert_not_called()

    def test_get_summary_status(self):
        res = self.client.get("/api/projects/1/summary/status")
        self.assertEqual(res.status_code, 200)
        self.assertIn(res.json()["status"], ["idle", "processing", "completed", "failed"])

    def test_get_and_update_summary_settings(self):
        get_res = self.client.get("/api/projects/1/summary/settings")
        self.assertEqual(get_res.status_code, 200)
        self.assertFalse(get_res.json()["auto_summary_enabled"])

        put_res = self.client.put(
            "/api/projects/1/summary/settings",
            json={"project_id": 1, "auto_summary_enabled": True, "min_time_minutes": 15, "min_messages": 5},
        )
        self.assertEqual(put_res.status_code, 200)
        self.assertTrue(put_res.json()["auto_summary_enabled"])
        self.assertEqual(put_res.json()["min_time_minutes"], 15)

    def test_summarize_async_mode_returns_202(self):
        res = self.client.post("/api/projects/1/summarize?async_mode=true")
        self.assertEqual(res.status_code, 202)
        self.assertEqual(res.json()["status"], "processing")



class SummaryRepositoryTests(unittest.TestCase):
    def test_project_lookup_uses_database_id_and_normalizes_checkpoint(self):
        conn = Mock()
        conn.cursor.return_value.execute.return_value.fetchone.side_effect = [
            (1, "server-1", "Discord", NOW.replace(tzinfo=None)),
            ("Saved summary", NOW.replace(tzinfo=None)),
        ]
        project = SummaryRepository().get_project(conn, 1)
        self.assertEqual(project.checkpoint, NOW)
        self.assertEqual(project.summary, "Saved summary")
        self.assertEqual(conn.cursor.return_value.execute.call_args_list[0].args[1], 1)

    def test_missing_project(self):
        conn = Mock()
        conn.cursor.return_value.execute.return_value.fetchone.return_value = None
        with self.assertRaises(SummaryError) as error:
            SummaryRepository().get_project(conn, 1)
        self.assertEqual(error.exception.status_code, 404)

    def test_unavailable_database(self):
        repo = SummaryRepository(lambda: None)
        with self.assertRaises(SummaryError) as error:
            with repo.connection():
                pass
        self.assertEqual(error.exception.status_code, 503)

    def test_connection_closes_after_failure(self):
        conn = Mock()
        repo = SummaryRepository(lambda: conn)
        with self.assertRaises(RuntimeError):
            with repo.connection():
                raise RuntimeError("failed")
        conn.close.assert_called_once()

    def test_lock_is_released_after_failure(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        cursor.fetchone.return_value = (0,)
        with self.assertRaises(RuntimeError):
            with SummaryRepository().locked(conn, 1):
                raise RuntimeError("failed")
        self.assertIn("sp_releaseapplock", cursor.execute.call_args.args[0])

    def test_failed_lock_does_not_release_another_requests_lock(self):
        conn = Mock()
        conn.cursor.return_value.fetchone.return_value = (-1,)
        with self.assertRaises(SummaryError):
            with SummaryRepository().locked(conn, 1):
                self.fail("Lock should not be acquired")
        self.assertEqual(conn.cursor.return_value.execute.call_count, 1)

    def test_save_both_fields_in_one_parameterized_statement(self):
        conn = Mock()
        SummaryRepository().save(conn, 1, "Summary ' with quotes", NOW)
        calls = conn.cursor.return_value.execute.call_args_list
        self.assertIn("INSERT INTO [Summary]", calls[0].args[0])
        self.assertEqual(calls[0].args[1:], (NOW.replace(tzinfo=None), "Summary ' with quotes", 1))
        self.assertIn("latest_summarization_time", calls[1].args[0])
        self.assertEqual(calls[1].args[1:], (NOW.replace(tzinfo=None), 1))

    def test_checkpoint_normalized_to_utc(self):
        self.assertEqual(utc("2026-11-13T19:30:00+07:00"), NOW.replace(microsecond=0))
        self.assertEqual(utc(datetime(2026, 11, 13, 12, 30)), NOW.replace(microsecond=0))


if __name__ == "__main__":
    unittest.main()
