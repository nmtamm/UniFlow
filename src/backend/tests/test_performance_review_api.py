"""Unit & router contract tests for Performance Review API and auth tokens."""

import io
import json
import unittest
import zipfile
from unittest.mock import MagicMock

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.routers.performance_review_router import (
    get_cycle_tracking,
    get_performance_review_service,
    update_review_task_weight,
)
from app.schemas.performance_review import (
    CycleTrackingSnapshotResponse,
    MemberAssignmentResponse,
    PeerEvaluationReportResponse,
    PendingReviewerItemResponse,
    PublishReviewResponse,
    ReminderTarget,
    ReviewCycleResponse,
    ReviewEvidenceTaskResponse,
    RevieweeProgressResponse,
    RevieweeStatsResponse,
    SendCycleReminderRequest,
    SendReminderResponse,
    UpdateTaskWeightRequest,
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


class PerformanceReviewTrackingVisibilityTest(unittest.TestCase):
    def setUp(self):
        self.snapshot = _sample_snapshot()
        self.snapshot.reviewees.append(
            self.snapshot.reviewees[0].model_copy(
                update={"id": "3", "isCalibrated": True, "finalRating": 5}
            )
        )
        self.snapshot.memberAssignments.append(
            self.snapshot.memberAssignments[0].model_copy(
                update={"id": "3", "isSelf": False, "draftMarkdown": "My peer draft"}
            )
        )
        self.repo = MagicMock()
        self.repo.get_tracking.return_value = self.snapshot
        self.service = PerformanceReviewService(backend=self.repo)
        self.service.database_services.projects = MagicMock()

    def tracking_response(self, role):
        self.service.database_services.projects.get_role.return_value = role
        return get_cycle_tracking(1, "cycle-test1", 1, self.service).model_dump(mode="json")

    def test_manager_receives_full_cycle_tracking(self):
        result = self.tracking_response("Manager")
        self.assertEqual(result, self.snapshot.model_dump(mode="json"))

    def test_member_receives_workspace_assignments_without_unpublished_reports(self):
        result = self.tracking_response("Member")
        self.assertEqual(result["reviewees"], [])
        self.assertEqual(result["pendingReviewers"], [])
        self.assertEqual(
            result["memberAssignments"],
            [assignment.model_dump(mode="json") for assignment in self.snapshot.memberAssignments],
        )

    def test_member_receives_only_own_published_final_report(self):
        self.snapshot.reviewees[0] = self.snapshot.reviewees[0].model_copy(
            update={"isCalibrated": True, "finalRating": 4, "managerReportMarkdown": "Final evaluation"}
        )
        result = self.tracking_response("Member")
        self.assertEqual([reviewee["id"] for reviewee in result["reviewees"]], ["1"])
        report = result["reviewees"][0]
        self.assertEqual(report["finalRating"], 4)
        self.assertEqual(report["managerReportMarkdown"], "Final evaluation")
        self.assertEqual(report["selfReportMarkdown"], "")
        self.assertEqual(report["peerReports"], [])
        self.assertEqual(report["peers"], [])
        self.assertTrue(self.snapshot.reviewees[0].peerReports)

    def test_user_outside_project_cannot_load_tracking(self):
        with self.assertRaises(HTTPException) as error:
            self.tracking_response(None)
        self.assertEqual(error.exception.status_code, 403)
        self.repo.get_tracking.assert_not_called()


class PerformanceReviewWeightPermissionsTest(unittest.TestCase):
    def setUp(self):
        self.repo = MagicMock()
        self.repo.update_task_weight.return_value = UpdateWeightResponse(calibratedPoints=3)
        self.service = PerformanceReviewService(backend=self.repo)
        self.service.database_services.projects = MagicMock()

    def test_member_can_update_own_self_weight(self):
        self.service.database_services.projects.get_role.return_value = "Member"
        body = UpdateTaskWeightRequest(taskId=101, role="self", weight="heavy")

        result = update_review_task_weight(1, "cycle-test1", "1", body, 1, self.service)

        self.assertEqual(result.calibratedPoints, 3)
        self.repo.update_task_weight.assert_called_once_with(1, "cycle-test1", "1", 1, body)

    def test_manager_can_update_manager_weight(self):
        self.service.database_services.projects.get_role.return_value = "Manager"
        body = UpdateTaskWeightRequest(taskId=101, role="manager", weight="heavy")

        result = update_review_task_weight(1, "cycle-test1", "1", body, 4, self.service)

        self.assertEqual(result.calibratedPoints, 3)
        self.repo.update_task_weight.assert_called_once_with(1, "cycle-test1", "1", 4, body)

    def test_member_cannot_update_manager_weight(self):
        self.service.database_services.projects.get_role.return_value = "Member"
        body = UpdateTaskWeightRequest(taskId=101, role="manager", weight="heavy")

        with self.assertRaises(HTTPException) as error:
            update_review_task_weight(1, "cycle-test1", "1", body, 1, self.service)

        self.assertEqual(error.exception.status_code, 403)
        self.repo.update_task_weight.assert_not_called()


class PerformanceReviewReminderRepositoryTest(unittest.TestCase):
    def setUp(self):
        self.conn = MagicMock()
        self.cursor = self.conn.cursor.return_value
        self.cursor.fetchone.side_effect = [("cycle-test1",), (1,)]
        self.repo = PerformanceReviewRepository(connection_factory=lambda: self.conn)
        self.body = SendCycleReminderRequest(
            cycleId="cycle-test1",
            projectId=1,
            scope="all_pending",
            targets=[
                ReminderTarget(revieweeId="2", reviewerId="2", reviewType="self"),
                ReminderTarget(revieweeId="3", reviewerId="2", reviewType="peer"),
            ],
        )

    def test_excludes_sender_and_records_other_targets_in_one_statement(self):
        self.body.targets.append(
            ReminderTarget(revieweeId="2", reviewerId="04", reviewType="peer")
        )
        result = self.repo.send_reminders(1, "cycle-test1", 4, self.body)

        self.assertEqual(result.sentCount, 1)
        self.assertEqual(self.cursor.execute.call_count, 2)  # Cycle lookup and one insert.
        sql, cycle_id, project_id, scope, manager_id, targets_json = (
            self.cursor.execute.call_args.args
        )
        self.assertIn("INSERT INTO [Performance_Cycle_Reminder]", sql)
        self.assertEqual(
            (cycle_id, project_id, scope, manager_id), ("cycle-test1", 1, "all_pending", 4)
        )
        self.assertEqual(
            json.loads(targets_json),
            [
                {"reviewee_id": 2, "reviewer_id": 2, "review_type": "self"},
                {"reviewee_id": 3, "reviewer_id": 2, "review_type": "peer"},
            ],
        )
        self.conn.commit.assert_called_once()

    def test_self_only_request_does_not_execute_an_insert(self):
        self.body.scope = "reviewer"
        self.body.targets = [ReminderTarget(revieweeId="2", reviewerId="4", reviewType="peer")]

        result = self.repo.send_reminders(1, "cycle-test1", 4, self.body)

        self.assertEqual(result.sentCount, 0)
        self.assertEqual(self.cursor.execute.call_count, 1)
        self.conn.commit.assert_not_called()

    def test_empty_targets_do_not_execute_an_insert(self):
        body = self.body.model_copy(update={"targets": []})
        result = self.repo.send_reminders(1, "cycle-test1", 4, body)

        self.assertEqual(result.sentCount, 0)
        self.assertEqual(self.cursor.execute.call_count, 1)
        self.conn.commit.assert_not_called()

    def test_invalid_later_target_prevents_any_reminder_from_being_written(self):
        self.body.targets[1].reviewerId = "invalid"

        with self.assertRaises(PerformanceReviewError) as error:
            self.repo.send_reminders(1, "cycle-test1", 4, self.body)

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.cursor.execute.call_count, 1)
        self.conn.commit.assert_not_called()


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
