"""Unit & router contract tests for Performance Review API and auth tokens."""

import io
import unittest
import zipfile
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from app.main import app
from app.routers.performance_review_router import get_performance_review_service
from app.schemas.performance_review import (
    CycleTrackingSnapshotResponse,
    MemberAssignmentResponse,
    PeerEvaluationReportResponse,
    PendingReviewerItemResponse,
    PublishReviewResponse,
    ReviewCycleResponse,
    ReviewEvidenceTaskResponse,
    RevieweeProgressResponse,
    RevieweeStatsResponse,
    SendReminderResponse,
    UpdateWeightResponse,
    UpsertReviewResponse,
)
from app.services.performance_review.repository import (
    PerformanceReviewError,
    PerformanceReviewRepository,
)
from app.services.performance_review.service import PerformanceReviewService
from app.utils.auth_token import create_access_token


def _sample_cycle(status: str = "peer_reviewing") -> ReviewCycleResponse:
    return ReviewCycleResponse(
        id="cycle-test1",
        projectId=1,
        name="Q4 2026 Review",
        timeSpan="01/10/2026 – 31/12/2026",
        startDate="2026-10-01",
        endDate="2026-12-31",
        deadline="2027-01-07",
        status=status,
        targetCount=1,
        memberSubmitted=False,
        hasPending=True,
    )


def _sample_snapshot() -> CycleTrackingSnapshotResponse:
    task = ReviewEvidenceTaskResponse(
        id=101,
        title="Build Performance Review API",
        status="On-Time",
        selfWeight="heavy",
        managerWeight="heavy",
        deadline="2026-11-28 · 18:00",
        completionTime="2026-11-28 · 16:00 (2h early)",
        managerReview="Solid schema and endpoints.",
    )
    reviewee = RevieweeProgressResponse(
        id="1",
        name="Doan Tuan Anh",
        excluded=False,
        status="low_tasks",
        tasksCount=1,
        hasSubmittedSelf=True,
        peers=["2"],
        peersSubmittedCount=1,
        defaultPoints=3,
        selfCalibratedPoints=3,
        isCalibrated=False,
        stats=RevieweeStatsResponse(completion="100%", onTime="100%"),
        tasks=[task],
        selfReportMarkdown="# Self Review\nDone.",
        peerReports=[
            PeerEvaluationReportResponse(
                reviewerId="2",
                reviewerName="Nguyen Chanh Chuong",
                submitted=True,
                submittedAt="2026-11-28",
                markdown="# Peer Review\nGreat.",
            )
        ],
        managerReportMarkdown="",
        finalRating=None,
    )
    return CycleTrackingSnapshotResponse(
        cycle=_sample_cycle(),
        reviewees=[reviewee],
        pendingReviewers=[
            PendingReviewerItemResponse(
                id="peer-1-2",
                revieweeId="1",
                revieweeName="Doan Tuan Anh",
                reviewerId="2",
                reviewerName="Nguyen Chanh Chuong",
                type="Peer Review",
                skipped=False,
            )
        ],
        memberAssignments=[
            MemberAssignmentResponse(
                id="1",
                name="Doan Tuan Anh",
                isSelf=True,
                submitted=True,
                stats=RevieweeStatsResponse(completion="100%", onTime="100%"),
                tasks=[task],
                draftMarkdown="# Self Review\nDone.",
            )
        ],
    )


class PerformanceReviewApiTest(unittest.TestCase):
    def setUp(self):
        self.repo = MagicMock()
        self.repo.list_cycles.return_value = [_sample_cycle()]
        self.repo.create_cycle.return_value = _sample_cycle()
        self.repo.resolve_deadline.return_value = _sample_cycle("deadline_extended")
        self.repo.skip_pending.return_value = _sample_cycle("manager_reviewing")
        self.repo.get_tracking.return_value = _sample_snapshot()
        self.repo.send_reminders.return_value = SendReminderResponse(
            sentCount=1, cycleId="cycle-test1"
        )
        self.repo.update_task_weight.return_value = UpdateWeightResponse(
            calibratedPoints=3
        )
        self.repo.upsert_review.return_value = UpsertReviewResponse(
            submitted=True, updatedAt="2026-11-28T10:00:00Z"
        )
        self.repo.publish_final_review.return_value = PublishReviewResponse(
            published=True, rating=5
        )
        self.repo._require_project_role.return_value = "manager"

        self.service = PerformanceReviewService(backend=self.repo)
        app.dependency_overrides[get_performance_review_service] = lambda: self.service
        self.client = TestClient(app)
        self.headers = {"Authorization": f"Bearer {create_access_token(4)}"}

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_service_defaults_to_performance_review_repository(self):
        service = PerformanceReviewService()

        self.assertIsInstance(service.backend, PerformanceReviewRepository)

    def test_requires_auth_token(self):
        resp = self.client.get("/api/projects/1/performance-cycles")
        self.assertEqual(resp.status_code, 401)

    def test_list_and_create_cycle(self):
        resp = self.client.get("/api/projects/1/performance-cycles", headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()[0]["id"], "cycle-test1")

        create_resp = self.client.post(
            "/api/projects/1/performance-cycles",
            headers=self.headers,
            json={
                "name": "Q4 2026 Review",
                "preset": "q4",
                "startDate": "2026-10-01",
                "endDate": "2026-12-31",
                "deadline": "2027-01-07",
                "metrics": ["completion_rate", "on_time_rate", "calibrated_points"],
                "assignments": [{"revieweeId": "1", "peerIds": ["2"], "excluded": False}],
            },
        )
        self.assertEqual(create_resp.status_code, 201)

    def test_tracking_weights_reviews_publish(self):
        snap = self.client.get(
            "/api/projects/1/performance-cycles/cycle-test1/tracking",
            headers=self.headers,
        )
        self.assertEqual(snap.status_code, 200)
        self.assertEqual(snap.json()["reviewees"][0]["id"], "1")

        w = self.client.patch(
            "/api/projects/1/performance-cycles/cycle-test1/reviewees/1/weights",
            headers=self.headers,
            json={"taskId": 101, "role": "manager", "weight": "heavy"},
        )
        self.assertEqual(w.status_code, 200)
        self.assertEqual(w.json()["calibratedPoints"], 3)

        rev = self.client.put(
            "/api/projects/1/performance-cycles/cycle-test1/reviews/self",
            headers=self.headers,
            json={
                "targetUserId": "1",
                "kind": "self",
                "markdown": "# Self\nUpdated",
                "submit": True,
            },
        )
        self.assertEqual(rev.status_code, 200)
        self.assertTrue(rev.json()["submitted"])

        pub = self.client.post(
            "/api/projects/1/performance-cycles/cycle-test1/reviewees/1/publish",
            headers=self.headers,
            json={"rating": 5, "markdown": "# Final\nExcellent"},
        )
        self.assertEqual(pub.status_code, 200)
        self.assertEqual(pub.json()["rating"], 5)

    def test_ai_fallback_and_exports(self):
        ai = self.client.post(
            "/api/projects/1/performance-cycles/cycle-test1/ai/report",
            headers=self.headers,
            json={"targetUserId": "1", "kind": "manager", "mode": "generate", "draftText": ""},
        )
        self.assertEqual(ai.status_code, 200)
        self.assertIn("Doan Tuan Anh", ai.json()["markdown"])

        md = self.client.get(
            "/api/projects/1/performance-cycles/cycle-test1/reviewees/1/export?format=markdown",
            headers=self.headers,
        )
        self.assertEqual(md.status_code, 200)
        self.assertIn("Doan Tuan Anh", md.text)

        docx = self.client.get(
            "/api/projects/1/performance-cycles/cycle-test1/reviewees/1/export?format=docx",
            headers=self.headers,
        )
        self.assertEqual(docx.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(docx.content)) as zf:
            self.assertIn("word/document.xml", zf.namelist())

        pdf = self.client.get(
            "/api/projects/1/performance-cycles/cycle-test1/reviewees/1/export?format=pdf",
            headers=self.headers,
        )
        self.assertEqual(pdf.status_code, 200)
        self.assertTrue(pdf.content.startswith(b"%PDF-1.4"))

    def test_forbidden_member_export_other(self):
        self.repo._require_project_role.return_value = "member"
        member_headers = {"Authorization": f"Bearer {create_access_token(2)}"}
        resp = self.client.get(
            "/api/projects/1/performance-cycles/cycle-test1/reviewees/1/export?format=markdown",
            headers=member_headers,
        )
        self.assertEqual(resp.status_code, 403)

    def test_error_mapping(self):
        self.repo.list_cycles.side_effect = PerformanceReviewError(403, "Forbidden")
        resp = self.client.get("/api/projects/1/performance-cycles", headers=self.headers)
        self.assertEqual(resp.status_code, 403)
