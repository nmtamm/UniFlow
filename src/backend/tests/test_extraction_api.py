"""Task extraction HTTP contract tests; no model, message source, or database."""

import copy
import json
import unittest
from pathlib import Path
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers.extraction_router import get_extraction_service, router
from app.schemas.extraction import ExtractionResponse
from app.services.extraction_services import ExtractionError, ExtractionService


def candidate(**updates):
    result = {
        "ref": "t1",
        "description": "Write tests for the extraction API.",
        "assignee_id": "u_04",
        "parent_ref": None,
        "purpose": "Testing",
        "due_date": "2026-11-15T23:59:00+07:00",
        "attachments": [],
    }
    result.update(updates)
    return result


class ExtractionApiTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.extract.return_value = {"tasks": [candidate()], "no_task_reason": None}
        self.service = ExtractionService(self.backend)
        self.app = FastAPI()
        self.app.include_router(router, prefix="/api")
        self.app.dependency_overrides[get_extraction_service] = lambda: self.service
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def post(self, **kwargs):
        return self.client.post("/api/extract", **kwargs)

    def extract(self):
        return self.post(json={"channel_id": "123456789012345678"})

    def test_returns_candidates_in_design_v4_shape(self):
        response = self.extract()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), self.backend.extract.return_value)
        self.backend.extract.assert_called_once_with("123456789012345678")

    def test_no_tasks_returns_informational_reason(self):
        self.backend.extract.return_value = {
            "tasks": [], "no_task_reason": "Chỉ có trao đổi chung, không có việc được giao.",
        }
        response = self.extract()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), self.backend.extract.return_value)

    def test_missing_assignee_and_deadline_remain_null_for_review(self):
        self.backend.extract.return_value["tasks"] = [candidate(assignee_id=None, due_date=None)]
        response = self.extract()
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["tasks"][0]["assignee_id"])
        self.assertIsNone(response.json()["tasks"][0]["due_date"])

    def test_parent_child_candidates_are_returned_without_database_ids(self):
        self.backend.extract.return_value["tasks"] = [
            candidate(assignee_id=None), candidate(ref="t2", parent_ref="t1"),
        ]
        response = self.extract()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["tasks"][1]["parent_ref"], "t1")
        self.assertNotIn("id", response.json()["tasks"][0])

    def test_links_and_timezone_are_preserved_exactly(self):
        link = "https://files.uniflow.app/p_01/spec.pdf?version=1&lang=vi#part-2"
        self.backend.extract.return_value["tasks"] = [candidate(attachments=[link])]
        response = self.extract()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["tasks"][0]["attachments"], [link])
        self.assertEqual(response.json()["tasks"][0]["due_date"], "2026-11-15T23:59:00+07:00")

    def test_both_platform_id_formats_are_strings(self):
        for channel in ("123456789012345678", "-1001234567890"):
            with self.subTest(channel=channel):
                self.assertEqual(self.post(json={"channel_id": channel}).status_code, 200)
                self.assertEqual(self.backend.extract.call_args.args[0], channel)

    def test_trims_channel_whitespace(self):
        self.assertEqual(self.post(json={"channel_id": " 123 "}).status_code, 200)
        self.backend.extract.assert_called_once_with("123")

    def test_invalid_request_is_rejected_before_extraction(self):
        invalid = (
            {}, {"channel_id": None}, {"channel_id": 123}, {"channel_id": True},
            {"channel_id": ""}, {"channel_id": " \t "}, {"channel_id": "x" * 101},
            {"channel_id": ["123"]}, {"channel_id": "123", "manager_id": "u_1"},
            {"channel_id": "123", "messages": []}, {"channel_id": "123", "last_fetched_at": "2026-11-13"},
        )
        for body in invalid:
            with self.subTest(body=body):
                self.assertEqual(self.post(json=body).status_code, 422)
        self.backend.extract.assert_not_called()

    def test_missing_body_and_malformed_json(self):
        self.assertEqual(self.post().status_code, 422)
        self.assertEqual(self.post(content="{", headers={"Content-Type": "application/json"}).status_code, 422)
        self.backend.extract.assert_not_called()

    def test_default_endpoint_reports_unconnected_integration(self):
        self.app.dependency_overrides.clear()
        response = self.extract()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"detail": "Task extraction service is not connected."})

    def test_known_integration_errors_map_to_http(self):
        for status in (400, 401, 403, 404, 409, 413, 429, 502, 503, 504):
            with self.subTest(status=status):
                self.backend.extract.side_effect = ExtractionError(status, "Safe failure message.")
                response = self.extract()
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json(), {"detail": "Safe failure message."})

    def test_rate_limit_preserves_retry_after(self):
        self.backend.extract.side_effect = ExtractionError(429, "Quota reached.", retry_after=60)
        response = self.extract()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["retry-after"], "60")

    def test_unexpected_failure_hides_internal_details(self):
        self.backend.extract.side_effect = RuntimeError("private API key")
        with self.assertLogs("app.routers.extraction_router", level="ERROR"):
            response = self.extract()
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("private API key", response.text)

    def test_invalid_pipeline_output_returns_502_not_422(self):
        invalid = (
            None, [], {}, {"tasks": [], "no_task_reason": None},
            {"tasks": [], "no_task_reason": " "},
            {"tasks": [candidate()], "no_task_reason": "No tasks"},
            {"tasks": [candidate()], "no_task_reason": None, "internal_prompt": "private"},
        )
        for result in invalid:
            with self.subTest(result=result):
                self.backend.extract.return_value = result
                response = self.extract()
                self.assertEqual(response.status_code, 502)
                self.assertEqual(response.json(), {"detail": "Task extraction service returned an invalid result."})

    def test_invalid_candidate_fields_return_502(self):
        invalid = (
            {"description": "x" * 601}, {"description": " "}, {"purpose": " "},
            {"due_date": "2026-02-30T23:59:00+07:00"},
            {"due_date": "2026-11-15T23:59:00"}, {"due_date": "tomorrow"},
            {"assignee_id": 123}, {"attachments": ["spec.pdf"]},
            {"attachments": [123]}, {"unknown": True},
        )
        for updates in invalid:
            with self.subTest(updates=updates):
                self.backend.extract.return_value["tasks"] = [candidate(**updates)]
                self.assertEqual(self.extract().status_code, 502)

    def test_nullable_fields_are_required_explicitly(self):
        for field in ("assignee_id", "parent_ref", "due_date", "attachments"):
            with self.subTest(field=field):
                task = candidate()
                del task[field]
                self.backend.extract.return_value["tasks"] = [task]
                self.assertEqual(self.extract().status_code, 502)

    def test_at_most_thirty_candidates(self):
        self.backend.extract.return_value["tasks"] = [candidate(ref=f"t{i}") for i in range(1, 31)]
        self.assertEqual(self.extract().status_code, 200)
        self.backend.extract.return_value["tasks"].append(candidate(ref="t31"))
        self.assertEqual(self.extract().status_code, 502)

    def test_accepts_typed_integration_result(self):
        self.backend.extract.return_value = ExtractionResponse.model_validate(self.backend.extract.return_value)
        self.assertEqual(self.extract().status_code, 200)

    def test_refresh_calls_pipeline_again_without_api_staging_state(self):
        self.assertEqual(self.extract().status_code, 200)
        self.assertEqual(self.extract().status_code, 200)
        self.assertEqual(self.backend.extract.call_count, 2)

    def test_design_v4_worked_output_matches_rest_schema(self):
        root = Path(__file__).resolve().parents[3]
        design = (root / "docs/analysis and design/Design-V4.md").read_text()
        output_section = design.split("Expected output (`example_output.json`):", 1)[1]
        example = json.loads(output_section.split("``` json", 1)[1].split("```", 1)[0])
        self.backend.extract.return_value = copy.deepcopy(example)
        response = self.extract()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), example)

    def test_openapi_exposes_documented_path_and_required_request(self):
        schema = self.client.get("/openapi.json").json()
        operation = schema["paths"]["/api/extract"]["post"]
        self.assertTrue(operation["requestBody"]["required"])
        self.assertIn("503", operation["responses"])
        response_schema = schema["components"]["schemas"]["ExtractionResponse"]
        self.assertEqual(response_schema["properties"]["tasks"]["maxItems"], 30)


if __name__ == "__main__":
    unittest.main()
