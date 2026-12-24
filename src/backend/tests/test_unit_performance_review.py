import asyncio
import json
import threading
import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.routers import feedback_router
from app.schemas.assignment_feedback import AssignmentFeedbackResponse
from app.schemas.performance_review import (
    CreateCycleRequest,
    CycleAssignmentInput,
    PublishFinalReviewRequest,
    ResolveDeadlineRequest,
    SaveManagerDraftRequest,
    SkipPendingRequest,
    UpdateTaskWeightRequest,
    UpsertReviewReportRequest,
)
from app.services.feedback.repository import FeedbackRepository
from app.services.feedback.service import FeedbackService
from app.services.performance_review.listener import (
    _parse_utc_deadline,
    handle_performance_review_scheduler_event,
    performance_review_scheduler_worker,
)
from app.services.performance_review.repository import (
    PerformanceReviewError,
    PerformanceReviewRepository,
)
from app.services.performance_review.scheduler import PerformanceReviewScheduler
from app.services.performance_review.service import (
    PerformanceReviewService,
    _is_invalid_gemini_key,
)


def _feedback_item(**overrides):
    fields = dict(
        id=14,
        task_id=5,
        project_id=1,
        requester_id=2,
        reason="deadline",
        member_feedback="Need more time",
        manager_response=None,
        requested_due_date="2026-12-20T23:59:00+07:00",
        status="open",
    )
    fields.update(overrides)
    return AssignmentFeedbackResponse(**fields)


class FeedbackRouterTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(feedback_router.router, prefix="/api")
        self.client = TestClient(app)

    def test_feedback_router_endpoints_success_and_errors(self):
        item_proj1 = _feedback_item(id=1, project_id=1)
        item_proj2 = _feedback_item(id=2, project_id=2)
        svc = Mock()
        svc.get_assignment_feedback = AsyncMock(return_value=[item_proj1, item_proj2])
        svc.get_assignment_feedback_by_id = AsyncMock(return_value=item_proj1)
        svc.reply_to_assignment_feedback = AsyncMock(return_value=True)
        svc.create_assignment_feedback = AsyncMock(return_value=True)

        with patch("app.routers.feedback_router.FeedbackService", return_value=svc):
            r1 = self.client.get("/api/2/feedbacks")
            self.assertEqual(r1.status_code, 200)
            self.assertEqual(len(r1.json()), 2)

            r2 = self.client.get("/api/2/projects/1/tasks/5/feedbacks/1")
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r2.json()["id"], 1)

            r3 = self.client.get("/api/2/projects/1/feedbacks")
            self.assertEqual(r3.status_code, 200)
            self.assertEqual([x["id"] for x in r3.json()], [1])

            r4 = self.client.post(
                "/api/2/projects/1/feedbacks/1/reply",
                json={"manager_feedback": "Approved", "status": "reviewed"},
            )
            self.assertEqual(r4.status_code, 200)
            self.assertTrue(r4.json()["success"])

            r5 = self.client.post(
                "/api/2/projects/1/tasks/5/feedbacks",
                json=item_proj1.model_dump(),
            )
            self.assertEqual(r5.status_code, 200)
            self.assertTrue(r5.json()["success"])

            # False / None / Exception error paths
            svc.get_assignment_feedback_by_id = AsyncMock(return_value=None)
            self.assertEqual(
                self.client.get("/api/2/projects/1/tasks/5/feedbacks/99").status_code,
                500,
            )

            svc.reply_to_assignment_feedback = AsyncMock(return_value=False)
            self.assertEqual(
                self.client.post(
                    "/api/2/projects/1/feedbacks/1/reply",
                    json={"manager_feedback": "x", "status": "reviewed"},
                ).status_code,
                500,
            )

            svc.create_assignment_feedback = AsyncMock(return_value=False)
            self.assertEqual(
                self.client.post(
                    "/api/2/projects/1/tasks/5/feedbacks",
                    json=item_proj1.model_dump(),
                ).status_code,
                500,
            )

            svc.get_assignment_feedback = AsyncMock(side_effect=RuntimeError("db down"))
            self.assertEqual(self.client.get("/api/2/feedbacks").status_code, 500)
            self.assertEqual(
                self.client.get("/api/2/projects/1/feedbacks").status_code, 500
            )


class FeedbackServiceAndRepositoryUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_feedback_service_delegates_all_methods(self):
        backend = Mock()
        fb1 = _feedback_item(id=1, project_id=1)
        fb2 = _feedback_item(id=2, project_id=2)
        backend.get_assignment_feedback.return_value = [fb1, fb2]
        backend.create_assignment_feedback.return_value = True
        backend.update_assignment_feedback.return_value = True
        backend.reply_to_assignment_feedback.return_value = True

        service = FeedbackService(backend=backend)
        self.assertEqual(len(await service.get_assignment_feedback()), 2)
        self.assertEqual(
            (await service.get_assignment_feedback_by_id(1, 1)).id, 1
        )
        self.assertIsNone(await service.get_assignment_feedback_by_id(1, 999))
        self.assertTrue(await service.create_assignment_feedback(fb1))
        self.assertTrue(await service.update_assignment_feedback(fb1))
        self.assertTrue(
            await service.reply_to_assignment_feedback(1, "Done", "reviewed")
        )

    def test_feedback_repository_edge_and_error_branches(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        repo = FeedbackRepository(connection_factory=lambda: conn)

        self.assertFalse(repo.update_feedback_record(cursor, 1, {}))

        # get_assignment_feedback exception
        cursor.execute.side_effect = RuntimeError("fail")
        with self.assertLogs("app.services.feedback.repository", level="ERROR"):
            self.assertIsNone(repo.get_assignment_feedback())
        conn.close.assert_called()

        # create_assignment_feedback rowcount==0 and exception
        cursor.execute.side_effect = None
        cursor.rowcount = 0
        with self.assertLogs("app.services.feedback.repository", level="WARNING"):
            self.assertFalse(repo.create_assignment_feedback(_feedback_item()))

        cursor.execute.side_effect = RuntimeError("insert err")
        with self.assertLogs("app.services.feedback.repository", level="ERROR"):
            self.assertFalse(repo.create_assignment_feedback(_feedback_item()))
        conn.rollback.assert_called()

        # update_assignment_feedback rowcount==0 and exception
        cursor.execute.side_effect = None
        cursor.rowcount = 0
        with self.assertLogs("app.services.feedback.repository", level="WARNING"):
            self.assertFalse(repo.update_assignment_feedback(_feedback_item()))

        cursor.execute.side_effect = RuntimeError("update err")
        with self.assertLogs("app.services.feedback.repository", level="ERROR"):
            self.assertFalse(repo.update_assignment_feedback(_feedback_item()))

        # reply_to_assignment_feedback rowcount==0 and exception
        cursor.execute.side_effect = None
        cursor.rowcount = 0
        with self.assertLogs("app.services.feedback.repository", level="WARNING"):
            self.assertFalse(repo.reply_to_assignment_feedback(1, "ok", "reviewed"))

        cursor.execute.side_effect = RuntimeError("reply err")
        with self.assertLogs("app.services.feedback.repository", level="ERROR"):
            self.assertFalse(repo.reply_to_assignment_feedback(1, "ok", "reviewed"))


class PerformanceReviewSchedulerAndListenerTests(unittest.IsolatedAsyncioTestCase):
    async def test_scheduler_lifecycle_and_advance_sync(self):
        repo = Mock()
        sched = PerformanceReviewScheduler(repository=repo)
        sched.scheduler = Mock()

        # Not started -> no-ops
        sched.shutdown()
        sched.schedule_cycle_deadline("1", datetime(2026, 12, 1, 0, 0))
        sched.cancel_cycle_deadline("1")
        sched.scheduler.add_job.assert_not_called()

        # Start and idempotent start
        sched.start(interval_minutes=2)
        sched.start(interval_minutes=2)
        sched.scheduler.start.assert_called_once()
        sched.scheduler.add_job.assert_called_once()

        # Schedule naive and aware deadlines
        sched.schedule_cycle_deadline("10", datetime(2026, 12, 1, 12, 0))
        sched.schedule_cycle_deadline(
            "11", datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
        )
        self.assertEqual(sched.scheduler.add_job.call_count, 3)

        # Cancel existing & non-existing job
        sched.scheduler.get_job.return_value = Mock()
        sched.cancel_cycle_deadline("10")
        sched.scheduler.remove_job.assert_called_once_with("pr_cycle_deadline_10")

        sched.scheduler.get_job.return_value = None
        sched.cancel_cycle_deadline("99")
        sched.scheduler.remove_job.assert_called_once()

        # Shutdown
        sched.shutdown()
        sched.scheduler.shutdown.assert_called_once_with(wait=False)

        # _advance_sync paths
        repo.advance_expired_cycles.return_value = 2
        self.assertEqual(await sched.advance_expired_cycles(), 2)

        repo.advance_expired_cycles.side_effect = PerformanceReviewError(503, "db down")
        self.assertEqual(sched._advance_sync(), 0)

        repo.advance_expired_cycles.side_effect = PerformanceReviewError(400, "bad")
        self.assertEqual(sched._advance_sync(), 0)

        repo.advance_expired_cycles.side_effect = RuntimeError("unexpected")
        self.assertEqual(sched._advance_sync(), 0)

    async def test_listener_parse_and_event_handling(self):
        self.assertIsNone(_parse_utc_deadline(None))
        self.assertIsNone(_parse_utc_deadline("   "))
        self.assertIsNone(_parse_utc_deadline(12345))
        self.assertEqual(
            _parse_utc_deadline(datetime(2026, 12, 1, 10, 0)),
            datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(
            _parse_utc_deadline("2026-12-01T10:00:00Z"),
            datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc),
        )

        mock_sched = Mock()
        await handle_performance_review_scheduler_event(
            [
                {"operation": "INSERT"},  # missing cycle_id
                {"cycle_id": 1, "operation": "DELETE", "status": "peer_reviewing"},
                {"cycle_id": 2, "operation": "UPDATE", "status": "completed"},
                {
                    "cycle_id": 3,
                    "operation": "INSERT",
                    "status": "peer_reviewing",
                    "deadline": "2026-12-10T00:00:00Z",
                },
            ],
            mock_sched,
        )
        mock_sched.cancel_cycle_deadline.assert_any_call("1")
        mock_sched.cancel_cycle_deadline.assert_any_call("2")
        mock_sched.schedule_cycle_deadline.assert_called_once_with(
            "3", datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)
        )

    def test_listener_worker_processes_messages_and_errors(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        stop_event = Mock()

        msg_sched = SimpleNamespace(
            conversation_handle="00000000-0000-0000-0000-000000000001",
            message_type_name="//UniFlow/PerformanceReviewScheduler",
            message_body=json.dumps([]).encode("utf-16-le"),
        )
        msg_end = SimpleNamespace(
            conversation_handle="00000000-0000-0000-0000-000000000002",
            message_type_name="http://schemas.microsoft.com/SQL/ServiceBroker/EndDialog",
            message_body=b"",
        )
        msg_err = SimpleNamespace(
            conversation_handle="00000000-0000-0000-0000-000000000003",
            message_type_name="http://schemas.microsoft.com/SQL/ServiceBroker/Error",
            message_body=b"err",
        )

        # 5 iterations: None -> sched -> end -> err -> exception, then stop
        stop_event.is_set.side_effect = [False, False, False, False, False, True]
        cursor.fetchone.side_effect = [
            None,
            msg_sched,
            msg_end,
            msg_err,
            RuntimeError("broker fail"),
        ]
        future = Mock()
        future.result.return_value = None

        loop = asyncio.new_event_loop()
        try:
            with patch(
                "app.services.performance_review.listener.get_db_connection",
                return_value=conn,
            ), patch(
                "app.services.performance_review.listener.asyncio.run_coroutine_threadsafe",
                side_effect=lambda coro, _loop: (coro.close(), future)[1],
            ):
                performance_review_scheduler_worker(loop, stop_event, Mock())
        finally:
            loop.close()

        conn.commit.assert_called()
        conn.rollback.assert_called_once()
        conn.close.assert_called_once()


class PerformanceReviewRepositoryUnitTests(unittest.TestCase):
    def _make_repo(self):
        conn = MagicMock()
        cursor = conn.cursor.return_value
        repo = PerformanceReviewRepository(connection_factory=lambda: conn)
        return repo, conn, cursor

    @staticmethod
    def _cycle_row(cycle_id=1, status="peer_reviewing"):
        return (
            cycle_id,
            1,
            "Sprint 1",
            "custom",
            "2026-12-01",
            "2026-12-08",
            datetime(2026, 12, 10, 17, 0),
            status,
            "[]",
        )

    def test_static_helpers_and_update_validations(self):
        repo, _, cursor = self._make_repo()
        self.assertEqual(
            repo._fmt_date(datetime(2026, 5, 1, 10, 0)), "2026-05-01"
        )
        self.assertEqual(repo._fmt_date(date(2026, 5, 2)), "2026-05-02")
        self.assertEqual(repo._fmt_span("bad", "date"), "bad – date")
        self.assertEqual(repo._fmt_dt(None), "")
        self.assertEqual(
            repo._fmt_dt(datetime(2026, 5, 1, 9, 30)), "2026-05-01 · 09:30"
        )
        self.assertEqual(
            repo._fmt_delta(datetime(2026, 5, 1, 10, 0), datetime(2026, 5, 1, 10, 0)),
            "on time",
        )
        self.assertEqual(
            repo._fmt_delta(datetime(2026, 5, 1, 12, 0), datetime(2026, 5, 1, 10, 30)),
            "1h 30m early",
        )
        self.assertEqual(
            repo._fmt_delta(datetime(2026, 5, 1, 10, 0), datetime(2026, 5, 1, 10, 15)),
            "15m late",
        )
        self.assertEqual(repo._cycle_status({"status": "completed"}), "completed")

        with self.assertRaises(PerformanceReviewError):
            repo._parse_int_id("0")

        with self.assertRaisesRegex(ValueError, "Unsupported"):
            repo._update_rows(cursor, "[T]", {"a": "[a]"}, {"bad": 1}, {"a": 1})
        with self.assertRaisesRegex(ValueError, "require fields"):
            repo._update_rows(cursor, "[T]", {"a": "[a]"}, {}, {"a": 1})

        cursor.rowcount = 1
        self.assertTrue(
            repo._update_rows(
                cursor, "[T]", {"a": "[a]"}, {"a": 2}, {"a": 1}, coalesce_fields={"a"}
            )
        )
        self.assertIn("COALESCE([a], ?)", cursor.execute.call_args.args[0])

    def test_advance_expired_cycles_all_projects(self):
        repo, conn, cursor = self._make_repo()
        cursor.rowcount = 0
        self.assertEqual(repo._advance_expired_cycles_cursor(cursor), 0)
        self.assertIn("WHERE [status] = 'peer_reviewing'", cursor.execute.call_args.args[0])

    def test_create_delete_resolve_skip_and_complete_cycle(self):
        repo, conn, cursor = self._make_repo()

        # delete_cycle 404 then success
        cursor.fetchone.return_value = None
        with self.assertRaises(PerformanceReviewError) as ctx:
            repo.delete_cycle(1, 99)
        self.assertEqual(ctx.exception.status_code, 404)

        cursor.fetchone.return_value = self._cycle_row()
        res = repo.delete_cycle(1, 1)
        self.assertTrue(res.deleted)
        conn.commit.assert_called()

        # create_cycle
        body = CreateCycleRequest(
            name="Q4",
            preset="custom",
            startDate="2026-12-01",
            endDate="2026-12-08",
            deadline=datetime(2027, 1, 10, 17, 0, tzinfo=timezone.utc),
            metrics=["completion_rate"],
            assignments=[
                CycleAssignmentInput(revieweeId="10", excluded=False, peerIds=["10", "11", "11"]),
                CycleAssignmentInput(revieweeId="12", excluded=True, peerIds=[]),
            ],
        )
        cursor.fetchone.side_effect = [(5,), self._cycle_row(5)]
        cursor.fetchall.side_effect = [[(10, False, False, False)], [(10, 11, False, False)]]
        created = repo.create_cycle(1, 1, body)
        self.assertEqual(created.id, "5")

        # resolve_deadline with skippedReviewerIds
        cursor.fetchone.side_effect = [self._cycle_row(5), self._cycle_row(5)]
        cursor.fetchall.side_effect = [[(10, False, False, True)], [(10, 11, False, True)]]
        resolved = repo.resolve_deadline(
            1,
            5,
            1,
            ResolveDeadlineRequest(
                extendedDeadline=datetime(2026, 12, 15, 17, 0, tzinfo=timezone.utc),
                skippedReviewerIds=["self-10", "peer-10-11"],
            ),
        )
        self.assertEqual(resolved.status, "peer_reviewing")

        # skip_pending with and without reviewerIds
        cursor.fetchone.side_effect = [
            self._cycle_row(5),
            self._cycle_row(5, "manager_reviewing"),
            self._cycle_row(5),
            self._cycle_row(5, "manager_reviewing"),
        ]
        cursor.fetchall.side_effect = [
            [(10, False, False, True)],
            [],
            [(10, False, False, True)],
            [],
        ]
        s1 = repo.skip_pending(1, 5, 1, SkipPendingRequest(reviewerIds=["self-10"]))
        self.assertEqual(s1.status, "manager_reviewing")
        s2 = repo.skip_pending(1, 5, 1, SkipPendingRequest(reviewerIds=[]))
        self.assertEqual(s2.status, "manager_reviewing")

    def test_get_tracking_builds_full_snapshot(self):
        repo, _, cursor = self._make_repo()
        cursor.fetchone.return_value = self._cycle_row(1, "manager_reviewing")
        cursor.fetchall.side_effect = [
            [(10, False, True, False), (20, False, False, False)],  # cycle reviewees
            [(10, 20, False, False)],  # cycle peers
            [
                (10, "Alice", False, True, "Self md", False, "Mgr md", 5, True),
                (20, "Bob", False, False, "", False, "", None, False),
            ],
            [(10, 20, "Bob", False, None, "", False)],
            [],  # weights for Alice
            [
                (101, "T1", datetime(2026, 12, 5, 12, 0), datetime(2026, 12, 5, 10, 0), "done", "Good"),
                (102, "T2", datetime(2026, 12, 5, 12, 0), datetime(2026, 12, 5, 13, 0), "done", None),
                (103, "T3", datetime(2026, 12, 6, 12, 0), None, "in_progress", None),
            ],  # tasks for Alice
            [(201, "heavy", "light")],  # weights for Bob
            [(201, "T4", datetime(2026, 12, 6, 12, 0), None, "done", None)],  # tasks for Bob
        ]

        snap = repo.get_tracking(1, 1, caller_id=20)
        self.assertEqual(len(snap.reviewees), 2)
        self.assertEqual(snap.reviewees[0].status, "normal")
        self.assertEqual(snap.reviewees[1].status, "low_tasks")
        self.assertEqual(len(snap.memberAssignments), 2)
        self.assertEqual(len(snap.pendingReviewers), 2)

    def test_get_tracking_excludes_manager_from_self_review_pending_and_assignments(self):
        repo, _, cursor = self._make_repo()
        cursor.fetchone.return_value = self._cycle_row(1, "peer_reviewing")
        cursor.fetchall.side_effect = [
            [(10, False, False, False, "Manager"), (20, False, True, False, "Member")],
            [],
            [
                (10, "Manager User", False, False, "", False, "", None, False, "Manager"),
                (20, "Member User", False, True, "Done", False, "", None, False, "Member"),
            ],
            [],
            [],
            [],
            [],
            [],
        ]

        snap = repo.get_tracking(1, 1, caller_id=10)
        self.assertFalse(snap.cycle.hasPending)
        self.assertEqual(snap.reviewees[0].role, "manager")
        self.assertEqual(snap.reviewees[1].role, "member")
        self.assertEqual(snap.pendingReviewers, [])
        self.assertEqual(snap.memberAssignments, [])

    def test_explicit_normal_is_independent_for_self_and_manager(self):
        repo, conn, cursor = self._make_repo()
        done = (1, "Ship", datetime(2026, 12, 4), None, "done", "")
        pending = (2, "Plan", datetime(2026, 12, 5), None, "to-do", "")
        cursor.fetchone.side_effect = [self._cycle_row(), (1,), (False,), None]
        cursor.fetchall.side_effect = [[(1, "normal_checked", "normal")], [done, pending]]
        result = repo.update_task_weight(
            1, 1, "10", 10, UpdateTaskWeightRequest(taskId=1, role="self", weight="normal")
        )
        self.assertEqual(result.calibratedPoints, 2)
        self.assertTrue(any(call.args[-2:] == ("normal_checked", "normal")
                            for call in cursor.execute.call_args_list))
        cursor.fetchone.side_effect = [self._cycle_row(1, "manager_reviewing")]
        cursor.fetchall.side_effect = [[(1, "normal_checked", "normal")], [done, pending]]
        with self.assertRaises(PerformanceReviewError) as error:
            repo.publish_final_review(
                1, 1, "10", 1, PublishFinalReviewRequest(rating=4, markdown="x" * 60)
            )
        self.assertEqual(error.exception.status_code, 409)
        cursor.fetchall.side_effect = [[(1, "normal_checked", "normal_checked")], [done, pending]]
        repo._require_weights(cursor, 1, 1, 10, self._cycle_row(), "manager")

    def test_missing_weight_blocks_submission_but_not_draft(self):
        repo, conn, cursor = self._make_repo()
        cursor.fetchone.side_effect = [self._cycle_row(), (False,)] * 2
        cursor.fetchall.side_effect = [[], [(1, "Ship", datetime(2026, 12, 4), None, "done", "")]]
        cursor.rowcount = 1
        body = UpsertReviewReportRequest(targetUserId="10", kind="self", markdown="a" * 60, submit=False)
        repo.upsert_review(1, 1, "self", 10, body)
        body.submit = True
        with self.assertRaises(PerformanceReviewError) as error:
            repo.upsert_review(1, 1, "self", 10, body)
        self.assertEqual(error.exception.status_code, 409)
        conn.commit.assert_called_once()

    def test_update_task_weight_upsert_draft_publish_and_complete(self):
        repo, conn, cursor = self._make_repo()

        # update_task_weight: caller != target for self -> 403
        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing")]
        with self.assertRaises(PerformanceReviewError) as c1:
            repo.update_task_weight(
                1, 1, "10", 20, UpdateTaskWeightRequest(taskId=1, role="self", weight="heavy")
            )
        self.assertEqual(c1.exception.status_code, 403)

        # task not found -> 404
        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing"), None]
        with self.assertRaises(PerformanceReviewError) as c2:
            repo.update_task_weight(
                1, 1, "10", 10, UpdateTaskWeightRequest(taskId=1, role="self", weight="heavy")
            )
        self.assertEqual(c2.exception.status_code, 404)

        # insert new weight + update existing weight
        cursor.fetchone.side_effect = [
            self._cycle_row(1, "peer_reviewing"),
            (1,),
            (False,),
            None,
        ]
        cursor.fetchall.side_effect = [[(1, "heavy", "normal")], [(1, "T1", datetime(2026, 12, 5, 12, 0), datetime(2026, 12, 5, 10, 0), "done", None)]]
        w1 = repo.update_task_weight(
            1, 1, "10", 10, UpdateTaskWeightRequest(taskId=1, role="self", weight="heavy")
        )
        self.assertEqual(w1.calibratedPoints, 3)

        cursor.fetchone.side_effect = [
            self._cycle_row(1, "manager_reviewing"),
            (1,),
            (99,),
        ]
        cursor.fetchall.side_effect = [[(1, "heavy", "light")], [(1, "T1", datetime(2026, 12, 5, 12, 0), datetime(2026, 12, 5, 10, 0), "done", None)]]
        w2 = repo.update_task_weight(
            1, 1, "10", 1, UpdateTaskWeightRequest(taskId=1, role="manager", weight="light")
        )
        self.assertEqual(w2.calibratedPoints, 1)

        # upsert_review: self caller != target -> 403
        with self.assertRaises(PerformanceReviewError) as u1:
            repo.upsert_review(
                1, 1, "self", 20, UpsertReviewReportRequest(targetUserId="10", kind="self", markdown="d", submit=False)
            )
        self.assertEqual(u1.exception.status_code, 403)

        # upsert_review: self not found -> 404; peer not assigned -> 403
        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing"), None]
        with self.assertRaises(PerformanceReviewError) as u2:
            repo.upsert_review(
                1, 1, "self", 10, UpsertReviewReportRequest(targetUserId="10", kind="self", markdown="d", submit=False)
            )
        self.assertEqual(u2.exception.status_code, 404)

        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing"), None]
        with self.assertRaises(PerformanceReviewError) as u3:
            repo.upsert_review(
                1, 1, "peer", 20, UpsertReviewReportRequest(targetUserId="10", kind="peer", markdown="d", submit=False)
            )
        self.assertEqual(u3.exception.status_code, 403)

        # save_manager_draft: wrong status -> 409; missing reviewee -> 404; success
        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing")]
        with self.assertRaises(PerformanceReviewError) as d1:
            repo.save_manager_draft(1, 1, "10", 1, SaveManagerDraftRequest(markdown="x"))
        self.assertEqual(d1.exception.status_code, 409)

        cursor.fetchone.side_effect = [self._cycle_row(1, "manager_reviewing")]
        cursor.rowcount = 0
        with self.assertRaises(PerformanceReviewError) as d2:
            repo.save_manager_draft(1, 1, "10", 1, SaveManagerDraftRequest(markdown="x"))
        self.assertEqual(d2.exception.status_code, 404)

        cursor.fetchone.side_effect = [self._cycle_row(1, "manager_reviewing")]
        cursor.rowcount = 1
        d3 = repo.save_manager_draft(1, 1, "10", 1, SaveManagerDraftRequest(markdown="x", rating=4))
        self.assertTrue(d3.saved)

        cursor.fetchall.side_effect = [[], [], [], []]
        # publish_final_review: peer_reviewing -> 409; completed -> 409; missing -> 404; success
        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing")]
        with self.assertRaises(PerformanceReviewError) as p0:
            repo.publish_final_review(
                1, 1, "10", 1, PublishFinalReviewRequest(rating=5, markdown="x" * 60)
            )
        self.assertEqual(p0.exception.status_code, 409)

        cursor.fetchone.side_effect = [self._cycle_row(1, "completed")]
        with self.assertRaises(PerformanceReviewError) as p1:
            repo.publish_final_review(
                1, 1, "10", 1, PublishFinalReviewRequest(rating=5, markdown="x" * 60)
            )
        self.assertEqual(p1.exception.status_code, 409)

        cursor.fetchone.side_effect = [self._cycle_row(1, "manager_reviewing")]
        cursor.rowcount = 0
        with self.assertRaises(PerformanceReviewError) as p2:
            repo.publish_final_review(
                1, 1, "10", 1, PublishFinalReviewRequest(rating=5, markdown="x" * 60)
            )
        self.assertEqual(p2.exception.status_code, 404)

        cursor.fetchone.side_effect = [self._cycle_row(1, "manager_reviewing")]
        cursor.rowcount = 1
        p3 = repo.publish_final_review(
            1, 1, "10", 1, PublishFinalReviewRequest(rating=5, markdown="x" * 60)
        )
        self.assertTrue(p3.published)

        # complete_cycle: wrong status -> 409; remaining > 0 -> 400; success
        cursor.fetchone.side_effect = [self._cycle_row(1, "peer_reviewing")]
        with self.assertRaises(PerformanceReviewError) as cc1:
            repo.complete_cycle(1, 1, 1)
        self.assertEqual(cc1.exception.status_code, 409)

        cursor.fetchone.side_effect = [self._cycle_row(1, "manager_reviewing"), (2,)]
        with self.assertRaises(PerformanceReviewError) as cc2:
            repo.complete_cycle(1, 1, 1)
        self.assertEqual(cc2.exception.status_code, 400)

        cursor.fetchone.side_effect = [
            self._cycle_row(1, "manager_reviewing"),
            (0,),
            self._cycle_row(1, "completed"),
        ]
        cursor.fetchall.side_effect = [[(10, False, True, False)], []]
        cc3 = repo.complete_cycle(1, 1, 1)
        self.assertEqual(cc3.status, "completed")


class PerformanceReviewServiceUnitTests(unittest.TestCase):
    def _make_service(self, role="manager"):
        backend = Mock()
        with patch("app.services.performance_review.service.DatabaseServices") as db_cls:
            db = db_cls.return_value
            db.projects.get_role.return_value = role
            service = PerformanceReviewService(backend=backend)
        return service, backend, db

    def test_role_and_validation_guards(self):
        service, backend, db = self._make_service(role=None)
        with self.assertRaises(PerformanceReviewError) as rm_none:
            service.require_manager(2, 1)
        self.assertEqual(rm_none.exception.status_code, 403)

        service, backend, db = self._make_service(role="")
        with self.assertRaises(PerformanceReviewError):
            service.list_cycles(1, 2)
        with self.assertRaises(PerformanceReviewError):
            service.update_task_weight(
                1, 1, "2", 2, UpdateTaskWeightRequest(taskId=1, role="self", weight="normal")
            )
        with self.assertRaises(PerformanceReviewError):
            service.upsert_review(
                1, 1, "self", 2, UpsertReviewReportRequest(targetUserId="2", kind="self", markdown="d", submit=False)
            )

        # Non-manager guards
        service_mem, _, db_mem = self._make_service(role="member")
        for fn in (
            lambda: service_mem.delete_cycle(1, "1", 2),
            lambda: service_mem.resolve_deadline(
                1, "1", 2, ResolveDeadlineRequest(extendedDeadline=datetime(2027, 1, 1, tzinfo=timezone.utc))
            ),
            lambda: service_mem.skip_pending(1, "1", 2, SkipPendingRequest(reviewerIds=[])),
            lambda: service_mem.send_reminders(1, "1", 2, Mock()),
            lambda: service_mem.save_manager_draft(1, "1", "2", 2, SaveManagerDraftRequest(markdown="x")),
            lambda: service_mem.publish_final_review(
                1, "1", "2", 2, PublishFinalReviewRequest(rating=4, markdown="x" * 60)
            ),
            lambda: service_mem.complete_cycle(1, "1", 2),
        ):
            with self.assertRaises(PerformanceReviewError) as ctx:
                fn()
            self.assertEqual(ctx.exception.status_code, 403)

        # create_cycle all excluded & manager peer via get_role
        svc_mgr, _, db_mgr = self._make_service(role="manager")
        with self.assertRaises(PerformanceReviewError) as ce1:
            svc_mgr.create_cycle(
                1,
                1,
                CreateCycleRequest.model_construct(
                    name="C",
                    preset="custom",
                    startDate="2026-12-01",
                    endDate="2026-12-08",
                    deadline=datetime(2026, 12, 10, tzinfo=timezone.utc),
                    metrics=["completion_rate"],
                    assignments=[CycleAssignmentInput(revieweeId="2", excluded=True, peerIds=[])],
                ),
            )
        self.assertEqual(ce1.exception.status_code, 400)

        db_mgr.projects.get_role.side_effect = ["manager", "manager"]
        with self.assertRaises(PerformanceReviewError) as ce2:
            svc_mgr.create_cycle(
                1,
                1,
                CreateCycleRequest(
                    name="C",
                    preset="custom",
                    startDate="2026-12-01",
                    endDate="2026-12-08",
                    deadline=datetime(2027, 1, 10, tzinfo=timezone.utc),
                    assignments=[
                        CycleAssignmentInput(revieweeId="2", excluded=False, peerIds=["abc", "9"])
                    ],
                ),
            )
        self.assertEqual(ce2.exception.status_code, 400)

    def test_invalid_gemini_key_helper(self):
        self.assertTrue(_is_invalid_gemini_key(SimpleNamespace(code=401, details=None)))
        self.assertFalse(_is_invalid_gemini_key(SimpleNamespace(code=400, details="not-dict")))
        self.assertFalse(_is_invalid_gemini_key(SimpleNamespace(code=400, details={"error": "not-dict"})))


if __name__ == "__main__":
    unittest.main()
