"""Unit tests for GeminiService extraction, sprint, and purpose proposal helpers."""

from __future__ import annotations

import json
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

from app.schemas.purpose import Purpose
from app.schemas.sprint import Sprint
from app.schemas.task import Message
from app.services.ai.gemini import GeminiService


class GeminiServiceUnitTests(unittest.TestCase):
    def test_extract_task_and_helper_branches(self):
        valid_payload = json.dumps({"tasks": []})
        client = MagicMock()
        client.models.generate_content.side_effect = [
            SimpleNamespace(text=""),  # empty response triggers fallback
            SimpleNamespace(text=valid_payload),
        ]
        svc = GeminiService(models=["m1", "m2"])
        msgs = [
            Message(sender_id="alice", content="Ship docs", timestamp="2026-12-26T10:00:00Z", attachments=[]),
            {"sender_id": "bob", "content": "Review PR", "timestamp": "2026-12-26T10:05:00Z", "attachments": []},
        ]
        res = svc.extract_task(client, ["Core"], ["Sprint 1"], msgs)
        self.assertIsNotNone(res)
        self.assertEqual(client.models.generate_content.call_count, 2)

        # All models fail -> returns None
        client_fail = MagicMock()
        client_fail.models.generate_content.side_effect = RuntimeError("quota")
        self.assertIsNone(GeminiService(models=["m1"]).extract_task_helper(client_fail, {"messages": []}))

        # strict=True re-raises immediately
        with self.assertRaises(RuntimeError):
            GeminiService(models=["m1"], strict=True).extract_task_helper(client_fail, {"messages": []})

    def test_sprint_propose_success_and_failure(self):
        valid_json = json.dumps({"proposals": []})
        client = MagicMock()
        client.models.generate_content.side_effect = [
            SimpleNamespace(text=""),  # fallback
            SimpleNamespace(text=valid_json),
        ]
        sprints = [
            Sprint(
                id=1,
                name="Sprint 1",
                description="Init",
                start_date="2026-12-01",
                end_date="2026-12-15",
                project_id=1,
                is_proposed=False,
            )
        ]
        res = GeminiService(models=["m1", "m2"]).sprint_propose(client, sprints, [])
        self.assertIsNotNone(res)
        self.assertEqual(res.proposals, [])

        client_fail = MagicMock()
        client_fail.models.generate_content.side_effect = RuntimeError("down")
        self.assertIsNone(GeminiService(models=["m1"]).sprint_propose(client_fail, [], []))

    def test_purpose_propose_success_and_failure(self):
        valid_json = json.dumps({"proposals": []})
        client = MagicMock()
        client.models.generate_content.side_effect = [
            SimpleNamespace(text=""),  # fallback
            SimpleNamespace(text=valid_json),
        ]
        purposes = [Purpose(id=1, description="API work", project_id=1, is_proposed=False)]
        res = GeminiService(models=["m1", "m2"]).purpose_propose(client, purposes, [])
        self.assertIsNotNone(res)
        self.assertEqual(res.proposals, [])

        client_fail = MagicMock()
        client_fail.models.generate_content.side_effect = RuntimeError("down")
        self.assertIsNone(GeminiService(models=["m1"]).purpose_propose(client_fail, [], []))


if __name__ == "__main__":
    unittest.main()
