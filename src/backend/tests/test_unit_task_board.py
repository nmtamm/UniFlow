import io
import json
import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error.task import TaskError
from app.routers.task_router import router as task_router
from app.schemas.task import ResourceCreate, TaskCreate, TaskResource, TaskResponse, TaskUpdate
from app.services.organization.repository import OrganizationRepository
from app.services.tasks.repository import TaskRepository
from app.utils.auth_token import get_current_user_id


def _sample_task(
    *,
    task_id: int = 10,
    project_id: int = 1,
    user_id: int = 7,
    personal: bool = False,
    status: str = "to-do",
) -> TaskResponse:
    return TaskResponse(
        id=task_id,
        title="Implement board",
        description="Build interactive board",
        due_date="2026-12-25T10:00:00Z",
        personal=personal,
        user_id=user_id,
        project_id=project_id,
        sprint_id=11,
        purpose_id=21,
        status=status,
        assigned_time="2026-12-18T10:00:00Z",
        parent_task_id=None,
        review=None,
        resources=[TaskResource(id=1, task_id=task_id, link="https://example.com/spec")],
    )


class _FakeCursor:
    def __init__(self, fetchone_results=None, fetchall_results=None, rowcount=1):
        self.fetchone_results = list(fetchone_results or [])
        self.fetchall_results = list(fetchall_results or [])
        self.rowcount = rowcount
        self.executed = []

    def execute(self, sql, *params):
        self.executed.append((sql, params))

    def fetchone(self):
        return self.fetchone_results.pop(0) if self.fetchone_results else None

    def fetchall(self):
        return self.fetchall_results.pop(0) if self.fetchall_results else []


class _FakeConnection:
    def __init__(self, cursor: _FakeCursor):
        self._cursor = cursor
        self.autocommit = True
        self.committed = False
        self.rolled_back = False
        self.closed = False

    def cursor(self):
        return self._cursor

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


class TaskRouterBoardUnitTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(task_router, prefix="/api")
        self.app.dependency_overrides[get_current_user_id] = lambda: 7
        self.client = TestClient(self.app, raise_server_exceptions=False)

    def tearDown(self):
        self.app.dependency_overrides.clear()

    def test_get_project_tasks_filters_other_users_personal_tasks(self):
        own_personal = _sample_task(task_id=1, user_id=7, personal=True)
        other_personal = _sample_task(task_id=2, user_id=8, personal=True)
        official = _sample_task(task_id=3, user_id=8, personal=False)
        with patch(
            "app.routers.task_router.TaskService.get_project_tasks",
            new=AsyncMock(return_value=[own_personal, other_personal, official]),
        ):
            res = self.client.get("/api/7/projects/1/tasks")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([item["id"] for item in res.json()], [1, 3])

    def test_get_project_tasks_rejects_mismatched_user_with_403(self):
        res = self.client.get("/api/8/projects/1/tasks")
        self.assertEqual(res.status_code, 403)

    def test_get_project_tasks_handles_empty_and_internal_error(self):
        with patch(
            "app.routers.task_router.TaskService.get_project_tasks",
            new=AsyncMock(return_value=None),
        ):
            res_empty = self.client.get("/api/7/projects/1/tasks")
        self.assertEqual(res_empty.status_code, 200)
        self.assertEqual(res_empty.json(), [])

        with patch(
            "app.routers.task_router.TaskService.get_project_tasks",
            new=AsyncMock(side_effect=RuntimeError("db down")),
        ):
            res_err = self.client.get("/api/7/projects/1/tasks")
        self.assertEqual(res_err.status_code, 500)

    def test_get_single_task_enforces_personal_privacy_and_404(self):
        own_personal = _sample_task(task_id=1, user_id=7, personal=True)
        other_personal = _sample_task(task_id=2, user_id=8, personal=True)
        with patch(
            "app.routers.task_router.TaskService.get_project_tasks",
            new=AsyncMock(return_value=[own_personal, other_personal]),
        ):
            ok = self.client.get("/api/7/projects/1/tasks/1")
            hidden = self.client.get("/api/7/projects/1/tasks/2")
            missing = self.client.get("/api/7/projects/1/tasks/999")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["id"], 1)
        self.assertEqual(hidden.status_code, 404)
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(self.client.get("/api/8/projects/1/tasks/1").status_code, 403)

    def test_edit_task_router_covers_success_feedback_validation_and_errors(self):
        current = _sample_task(task_id=10, project_id=1, status="to-do")
        payload = {
            "task": current.model_dump(mode="json"),
            "feedback": {
                "id": 5,
                "task_id": 10,
                "project_id": 1,
                "requester_id": 8,
                "reason": "scope",
                "member_feedback": "Need narrower scope",
                "manager_response": "Looks good",
                "status": "closed",
            },
        }
        with (
            patch("app.routers.task_router.TaskService.get_task_by_id", new=AsyncMock(return_value=current)),
            patch("app.routers.task_router.FeedbackService.update_assignment_feedback", new=AsyncMock(return_value=True)),
            patch("app.routers.task_router.TaskService.update", new=AsyncMock(return_value=True)),
        ):
            res = self.client.post("/api/7/projects/1/tasks/10", json=payload)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["success"])

        self.assertEqual(self.client.post("/api/8/projects/1/tasks/10", json=payload).status_code, 403)

        bad_status_payload = {"task": {**current.model_dump(mode="json"), "status": None}}
        with patch("app.routers.task_router.TaskService.get_task_by_id", new=AsyncMock(return_value=current)):
            res_400 = self.client.post("/api/7/projects/1/tasks/10", json=bad_status_payload)
        self.assertEqual(res_400.status_code, 400)

        with patch("app.routers.task_router.TaskService.get_task_by_id", new=AsyncMock(return_value=None)):
            res_404 = self.client.post("/api/7/projects/1/tasks/10", json=payload)
        self.assertEqual(res_404.status_code, 404)

    def test_accept_and_status_routes_map_task_error_and_unexpected_error(self):
        accepted = _sample_task(task_id=10, status="to-do")
        with patch(
            "app.routers.task_router.TaskService.accept_task_service",
            new=AsyncMock(return_value=accepted),
        ):
            res = self.client.post("/api/7/projects/1/tasks/10/accept")
        self.assertEqual(res.status_code, 200)

        with patch(
            "app.routers.task_router.TaskService.accept_task_service",
            new=AsyncMock(side_effect=TaskError(409, "Already accepted")),
        ):
            res_409 = self.client.post("/api/7/projects/1/tasks/10/accept")
        self.assertEqual(res_409.status_code, 409)

        with patch(
            "app.routers.task_router.TaskService.accept_task_service",
            new=AsyncMock(side_effect=RuntimeError("boom")),
        ):
            res_500 = self.client.post("/api/7/projects/1/tasks/10/accept")
        self.assertEqual(res_500.status_code, 500)

        with patch(
            "app.routers.task_router.TaskService.update_task_status_service",
            new=AsyncMock(side_effect=TaskError(409, "Stale status")),
        ):
            res_patch = self.client.patch(
                "/api/7/projects/1/tasks/10/status",
                json={"expected_status": "to-do", "status": "on-going"},
            )
        self.assertEqual(res_patch.status_code, 409)

    def test_get_tasks_messaging_route_success_and_error(self):
        with patch(
            "app.routers.task_router.TaskService.get_tasks",
            new=AsyncMock(return_value=[{"id": 1, "title": "T1"}]),
        ):
            res = self.client.get("/api/tasks", params={"messaging_account_id": "m1", "server_id": "s1"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()), 1)

        with patch(
            "app.routers.task_router.TaskService.get_tasks",
            new=AsyncMock(side_effect=RuntimeError("db error")),
        ):
            res_err = self.client.get("/api/tasks", params={"messaging_account_id": "m1", "server_id": "s1"})
        self.assertEqual(res_err.status_code, 500)

    def test_create_manual_task_validation_and_error_mapping(self):
        res_bad = self.client.post("/api/7/projects/1/tasks", data={"task": "{not-json"})
        self.assertEqual(res_bad.status_code, 422)

        valid_json = json.dumps(
            {
                "title": "New Task",
                "description": "Details",
                "due_date": "2026-12-25T10:00:00Z",
                "personal": False,
                "user_id": 8,
            }
        )
        with patch(
            "app.routers.task_router.TaskService.create",
            new=AsyncMock(side_effect=TaskError(403, "Managers only")),
        ):
            res_403 = self.client.post("/api/7/projects/1/tasks", data={"task": valid_json})
        self.assertEqual(res_403.status_code, 403)

    def test_resource_routes_cover_link_multipart_and_delete(self):
        resource = TaskResource(id=20, task_id=10, link="https://example.com/doc")
        with patch(
            "app.routers.task_router.TaskService.add_resource",
            new=AsyncMock(return_value=resource),
        ):
            res_link = self.client.post(
                "/api/7/projects/1/tasks/10/resources",
                json={"link": "https://example.com/doc"},
            )
        self.assertEqual(res_link.status_code, 201)

        with patch(
            "app.routers.task_router.TaskService.add_resource_files",
            new=AsyncMock(return_value=[resource]),
        ):
            res_file = self.client.post(
                "/api/7/projects/1/tasks/10/resources",
                files=[("files", ("spec.txt", io.BytesIO(b"hello"), "text/plain"))],
            )
        self.assertEqual(res_file.status_code, 201)

        res_empty_form = self.client.post(
            "/api/7/projects/1/tasks/10/resources",
            files=[("other", ("empty.txt", io.BytesIO(b"empty"), "text/plain"))],
        )
        self.assertEqual(res_empty_form.status_code, 422)

        with patch(
            "app.routers.task_router.TaskService.remove_resource",
            new=AsyncMock(return_value=None),
        ):
            res_del = self.client.delete("/api/7/projects/1/tasks/10/resources/20")
        self.assertEqual(res_del.status_code, 204)

    # --- Real Security / Error-Mapping Defects Exposed in task_router.py ---

    def test_accept_task_rejects_mismatched_authenticated_user(self):
        """Defect: accept_task_router does not verify get_current_user_id against path user_id."""
        with patch(
            "app.routers.task_router.TaskService.accept_task_service",
            new=AsyncMock(return_value=_sample_task(task_id=10, user_id=8, status="to-do")),
        ):
            res = self.client.post("/api/8/projects/1/tasks/10/accept")
        self.assertEqual(res.status_code, 403)

    def test_create_manual_task_rejects_mismatched_authenticated_user(self):
        """Defect: create_manual_task does not verify get_current_user_id against path user_id."""
        valid_json = json.dumps(
            {
                "title": "Spoofed Task",
                "description": "Details",
                "due_date": "2026-12-25T10:00:00Z",
                "personal": False,
                "user_id": 8,
            }
        )
        with patch(
            "app.routers.task_router.TaskService.create",
            new=AsyncMock(return_value=_sample_task(task_id=10)),
        ):
            res = self.client.post("/api/8/projects/1/tasks", data={"task": valid_json})
        self.assertEqual(res.status_code, 403)

    def test_update_task_metadata_maps_task_error_to_http_status(self):
        """Defect: update_task_metadata lacks `except TaskError`, leaking HTTP 500 instead of 409."""
        with patch(
            "app.routers.task_router.TaskService.update",
            new=AsyncMock(side_effect=TaskError(409, "Task is locked in review.")),
        ):
            res = self.client.patch("/api/7/projects/1/tasks/10", json={"sprint_id": 12})
        self.assertEqual(res.status_code, 409)

    def test_delete_task_maps_task_error_to_http_status(self):
        """Defect: delete_pending_task lacks `except TaskError`, leaking HTTP 500 instead of 409."""
        with patch(
            "app.routers.task_router.TaskService.delete_task",
            new=AsyncMock(side_effect=TaskError(409, "Only pending-accept tasks can be deleted.")),
        ):
            res = self.client.delete("/api/7/projects/1/tasks/10")
        self.assertEqual(res.status_code, 409)

    def test_legacy_extract_project_and_router_error_paths(self):
        # legacy_extract_project branches under PROJECT_BYO_LLM_ENABLED=false
        proj_idle = SimpleNamespace(extraction_status="idle")
        proj_proc = SimpleNamespace(extraction_status="processing")
        proj_svc = MagicMock()
        org_svc = MagicMock()
        org_svc.get_project_sprint_names = AsyncMock(return_value=["S1"])
        org_svc.get_project_purpose_descriptions = AsyncMock(return_value=["P1"])
        ext_svc = MagicMock()

        with (
            patch.dict("os.environ", {"PROJECT_BYO_LLM_ENABLED": "false"}),
            patch("app.routers.task_router.ProjectService", return_value=proj_svc),
            patch("app.routers.task_router.OrganizationService", return_value=org_svc),
            patch("app.routers.task_router.ExtractionService", return_value=ext_svc),
            patch("app.routers.task_router.GEMINI_API_KEYS", ["k1", "k2"]),
            patch("app.routers.task_router.genai.Client"),
        ):
            # 404 when project missing
            proj_svc.get_project = AsyncMock(return_value=None)
            self.assertEqual(self.client.post("/api/7/projects/1/extracted-tasks").status_code, 404)

            # LLM disabled skip
            proj_svc.get_project = AsyncMock(return_value=proj_idle)
            proj_svc.llm_call_enabled = AsyncMock(return_value=False)
            r_skip = self.client.post("/api/7/projects/1/extracted-tasks")
            self.assertEqual(r_skip.status_code, 200)
            self.assertIn("skipped", r_skip.json()["message"])

            # Already processing skip
            proj_svc.llm_call_enabled = AsyncMock(return_value=True)
            proj_svc.get_project = AsyncMock(return_value=proj_proc)
            r_proc = self.client.post("/api/7/projects/1/extracted-tasks")
            self.assertEqual(r_proc.json()["status"], "processing")

            # Retry across keys then succeed
            proj_svc.get_project = AsyncMock(side_effect=[proj_idle, SimpleNamespace(extraction_status="completed")])
            ext_svc.auto_extract_task = AsyncMock(side_effect=[RuntimeError("k1 err"), ["t1"]])
            r_ok = self.client.post("/api/7/projects/1/extracted-tasks")
            self.assertEqual(r_ok.status_code, 200)
            self.assertEqual(r_ok.json()["status"], "completed")

            # All keys fail -> status failed
            proj_svc.get_project = AsyncMock(return_value=proj_idle)
            ext_svc.auto_extract_task = AsyncMock(side_effect=RuntimeError("boom"))
            r_fail = self.client.post("/api/7/projects/1/extracted-tasks")
            self.assertEqual(r_fail.json()["status"], "failed")

        # Resource routes 403 mismatch & TaskError mapping
        self.assertEqual(self.client.get("/api/8/projects/1/tasks/10/resources").status_code, 403)
        self.assertEqual(self.client.delete("/api/8/projects/1/tasks/10/resources/20").status_code, 403)
        with patch(
            "app.routers.task_router.TaskService.list_resources",
            new=AsyncMock(side_effect=TaskError(404, "Task not found.")),
        ):
            self.assertEqual(self.client.get("/api/7/projects/1/tasks/10/resources").status_code, 404)
        with patch(
            "app.routers.task_router.TaskService.add_resource",
            new=AsyncMock(side_effect=TaskError(409, "Conflict.")),
        ):
            self.assertEqual(
                self.client.post("/api/7/projects/1/tasks/10/resources", json={"link": "https://example.com"}).status_code,
                409,
            )
        with patch(
            "app.routers.task_router.TaskService.remove_resource",
            new=AsyncMock(side_effect=TaskError(403, "Forbidden.")),
        ):
            self.assertEqual(self.client.delete("/api/7/projects/1/tasks/10/resources/20").status_code, 403)

        # Error branches in get_task, update_task_status, edit_task
        with patch(
            "app.routers.task_router.TaskService.get_project_tasks",
            new=AsyncMock(side_effect=RuntimeError("boom")),
        ):
            self.assertEqual(self.client.get("/api/7/projects/1/tasks/10").status_code, 500)
        with patch(
            "app.routers.task_router.TaskService.update_task_status_service",
            new=AsyncMock(side_effect=RuntimeError("boom")),
        ):
            self.assertEqual(
                self.client.patch(
                    "/api/7/projects/1/tasks/10/status",
                    json={"expected_status": "to-do", "status": "on-going"},
                ).status_code,
                500,
            )
        with (
            patch("app.routers.task_router.TaskService.get_task_by_id", new=AsyncMock(return_value=_sample_task())),
            patch("app.routers.task_router.FeedbackService.update_assignment_feedback", new=AsyncMock(return_value=False)),
        ):
            payload = {"task": _sample_task().model_dump(mode="json"), "feedback": {"id": 1, "task_id": 10, "project_id": 1, "requester_id": 7, "reason": "scope", "member_feedback": "x", "status": "open"}}
            self.assertEqual(self.client.post("/api/7/projects/1/tasks/10", json=payload).status_code, 500)
        with (
            patch("app.routers.task_router.TaskService.get_task_by_id", new=AsyncMock(return_value=_sample_task())),
            patch("app.routers.task_router.TaskService.update", new=AsyncMock(return_value=False)),
        ):
            self.assertEqual(
                self.client.post("/api/7/projects/1/tasks/10", json={"task": _sample_task().model_dump(mode="json")}).status_code,
                500,
            )
        with (
            patch("app.routers.task_router.TaskService.get_task_by_id", new=AsyncMock(return_value=_sample_task())),
            patch("app.routers.task_router.TaskService.update", new=AsyncMock(side_effect=ValueError("bad"))),
        ):
            self.assertEqual(
                self.client.post("/api/7/projects/1/tasks/10", json={"task": _sample_task().model_dump(mode="json")}).status_code,
                400,
            )


class TaskRepositoryUnitTests(unittest.TestCase):
    def test_connection_raises_503_when_unavailable_and_rolls_back_on_error(self):
        repo_none = TaskRepository(connection_factory=lambda: None)
        with self.assertRaises(TaskError) as ctx:
            with repo_none.connection():
                pass
        self.assertEqual(ctx.exception.status_code, 503)

        conn = _FakeConnection(_FakeCursor())
        repo = TaskRepository(connection_factory=lambda: conn)
        with self.assertRaises(RuntimeError):
            with repo.connection(transactional=True):
                raise RuntimeError("sql failure")
        self.assertTrue(conn.rolled_back)
        self.assertTrue(conn.closed)

    def test_create_official_task_with_link_and_due_date_validation(self):
        now = datetime(2026, 12, 18, 10, 0, 0)
        later = datetime(2026, 12, 25, 10, 0, 0)
        cursor = _FakeCursor(fetchone_results=[(now, later), (55,), (101,)])
        conn = _FakeConnection(cursor)
        repo = TaskRepository(connection_factory=lambda: conn)
        req = TaskCreate(
            title="New Task",
            description="Body",
            due_date="2026-12-25T10:00:00Z",
            personal=False,
            user_id=8,
            resources=["https://example.com/a"],
        )
        task_id = repo.create(1, req, files=[], actor_user_id=7)
        self.assertEqual(task_id, 55)
        self.assertTrue(conn.committed)

        # Past due date rejected with 422
        bad_cursor = _FakeCursor(fetchone_results=[(later, now)])
        bad_repo = TaskRepository(connection_factory=lambda: _FakeConnection(bad_cursor))
        with self.assertRaises(TaskError) as ctx:
            bad_repo.create(1, req, files=[], actor_user_id=7)
        self.assertEqual(ctx.exception.status_code, 422)

    def test_update_and_update_task_record_validations(self):
        cursor = _FakeCursor(
            fetchone_results=[(10, 1, "Updated", "Desc", None, None, 7, "to-do", False, None, 11, 21, None)],
            rowcount=1,
        )
        conn = _FakeConnection(cursor)
        repo = TaskRepository(connection_factory=lambda: conn)
        repo.update(10, TaskUpdate(title="Updated", due_date="2026-12-26T10:00:00Z"))
        self.assertGreaterEqual(len(cursor.executed), 2)

        with self.assertRaises(TaskError) as empty_ctx:
            repo.update(10, SimpleNamespace(model_dump=lambda exclude_unset=True: {}))
        self.assertEqual(empty_ctx.exception.status_code, 400)

        with self.assertRaises(ValueError):
            TaskRepository.update_task_record(cursor, 10, {"unknown_col": 1})
        with self.assertRaises(ValueError):
            TaskRepository.update_task_record(cursor, None, {"title": "A"}, filters=None)
        with self.assertRaises(ValueError):
            TaskRepository.update_task_record(cursor, 10, {"title": "A"}, filters={"id": 10})
        self.assertFalse(TaskRepository.update_task_record(cursor, 10, {}))
        self.assertFalse(TaskRepository.update_task_record(cursor, None, {"title": "A"}, filters={"status": []}))

    def test_add_list_remove_resources_and_task_context_and_delete(self):
        cursor = _FakeCursor(
            fetchone_results=[(77,), (1, "to-do", 0, 8, 0), (10,)],
            fetchall_results=[[(77, "https://example.com/a", 10)]],
        )
        conn = _FakeConnection(cursor)
        repo = TaskRepository(connection_factory=lambda: conn)

        res = repo.add_resource(10, ResourceCreate(link="https://example.com/a"))
        self.assertEqual(res.id, 77)
        listed = repo.list_resources(10)
        self.assertEqual(len(listed), 1)
        repo.remove_resource(10, 77)
        ctx = repo.task_context(10)
        self.assertEqual(ctx["project_id"], 1)
        repo.delete_task(10, 1)

        # Conflict when delete returns no row
        empty_del_repo = TaskRepository(connection_factory=lambda: _FakeConnection(_FakeCursor(fetchone_results=[None])))
        with self.assertRaises(TaskError) as del_ctx:
            empty_del_repo.delete_personal_task(10, 1, 7)
        self.assertEqual(del_ctx.exception.status_code, 409)

    def test_update_task_status_atomic_handles_done_and_conflicts(self):
        # Done succeeds when no unfinished children
        cursor_ok = _FakeCursor(fetchone_results=[(1,), None], rowcount=1)
        conn_ok = _FakeConnection(cursor_ok)
        repo_ok = TaskRepository(connection_factory=lambda: conn_ok)
        self.assertTrue(repo_ok.update_task_status_atomic(10, "in-review", "done", review="Approved"))
        self.assertTrue(conn_ok.committed)

        # Blocked when unfinished rework child exists
        cursor_blocked = _FakeCursor(fetchone_results=[(1,), (1,)], rowcount=1)
        conn_blocked = _FakeConnection(cursor_blocked)
        repo_blocked = TaskRepository(connection_factory=lambda: conn_blocked)
        self.assertFalse(repo_blocked.update_task_status_atomic(10, "in-review", "done", review="Approved"))
        self.assertTrue(conn_blocked.rolled_back)

    def test_get_project_tasks_get_tasks_reminders_and_metadata_helpers(self):
        due = datetime(2026, 12, 25, 10, 0, 0)
        assigned = datetime(2026, 12, 18, 10, 0, 0)
        cursor = _FakeCursor(
            fetchall_results=[
                [(10, "T1", "Desc", due, False, 7, 1, 11, 21, "to-do", assigned, None, None)],
                [(1, "https://example.com/a", 10)],
                [(10, "T1", "Desc", due, "to-do")],
                [(10, "T1", "Desc", "to-do", 1, 7, assigned, due)],
            ],
            fetchone_results=[(10, "T1", "Desc", due, False, 7, 1, 11, 21, "to-do", assigned, None, None)],
        )
        # Separate connection per call
        repo = TaskRepository(connection_factory=lambda: _FakeConnection(cursor))
        tasks = repo.get_project_tasks(1)
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0].resources[0].link, "https://example.com/a")

        bot_tasks = repo.get_tasks(7, 1)
        self.assertEqual(bot_tasks[0]["due_date"], "25/12/2026")

        rem_tasks = repo.get_project_tasks_for_reminders(1)
        self.assertEqual(rem_tasks[0]["id"], 10)

        # Single task fetch
        single_cursor = _FakeCursor(
            fetchone_results=[(10, "T1", "Desc", due, False, 7, 1, 11, 21, "to-do", assigned, None, None)],
            fetchall_results=[[(1, "https://example.com/a", 10)]],
        )
        single_repo = TaskRepository(connection_factory=lambda: _FakeConnection(single_cursor))
        single = single_repo.get_task_by_id(10)
        self.assertIsNotNone(single)
        self.assertEqual(single.id, 10)

        # Sprint/purpose helpers + UTC converter
        meta_repo = TaskRepository(connection_factory=lambda: _FakeConnection(_FakeCursor(rowcount=1)))
        meta_repo.update_task_sprint_id(10, 12)
        meta_repo.update_task_purpose_id(10, 22)
        self.assertEqual(
            TaskRepository.to_utc_datetime("2026-12-25T10:00:00Z").tzinfo,
            timezone.utc,
        )
        self.assertIsNone(TaskRepository.to_utc_datetime(None))


class OrganizationRepositoryUnitTests(unittest.TestCase):
    def test_create_sprint_and_purpose_and_date_validation(self):
        cursor = _FakeCursor(fetchone_results=[(1,), (11,), (1,), (21,)])
        conn = _FakeConnection(cursor)
        repo = OrganizationRepository(connection_factory=lambda: conn)

        sprint = repo.create_sprint(1, "Sprint 1", "Desc", "2026-12-01", "2026-12-10", is_proposed=False)
        self.assertEqual(sprint.id, 11)
        purpose = repo.create_purpose(1, "Backend", False)
        self.assertEqual(purpose.id, 21)

        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as bad_dates:
            repo._validate_sprint_date_order("2026-12-10", "2026-12-01")
        self.assertEqual(bad_dates.exception.status_code, 400)

        with self.assertRaises(HTTPException) as bad_fmt:
            repo._validate_sprint_date_order("not-a-date", "2026-12-01")
        self.assertEqual(bad_fmt.exception.status_code, 422)

    def test_get_sprints_purposes_and_proposal_crud(self):
        cursor = _FakeCursor(
            fetchall_results=[
                [(11, "Sprint 1", "Desc", date(2026, 12, 1), date(2026, 12, 10), False)],
                [(21, "Backend", True)],
                [(10, 11, 21)],
            ],
            fetchone_results=[None, (1,)],
        )
        repo = OrganizationRepository(connection_factory=lambda: _FakeConnection(cursor))

        self.assertEqual(len(repo.get_project_sprints(1)), 1)
        self.assertEqual(len(repo.get_project_purposes(1)), 1)
        repo.add_or_update_proposal(sprint_id=11, purpose_id=None, task_ids=[10, 11])
        self.assertEqual(len(repo.get_proposal_assignments(True, True)), 1)

        with self.assertRaises(ValueError):
            repo.add_or_update_proposal(sprint_id=1, purpose_id=2, task_ids=[10])
        with self.assertRaises(ValueError):
            repo.add_or_update_proposal(sprint_id=None, purpose_id=None, task_ids=[10])

        repo.delete_proposal(10, sprint=True, purpose=False)
        repo.delete_proposal(10, sprint=False, purpose=True)
        repo.delete_proposal(10, sprint=True, purpose=True)
        repo.update_sprint_proposed_status(11, False)
        repo.update_purpose_proposed_status(21, False)
        repo.delete_sprint(11)
        repo.delete_purpose(21)


if __name__ == "__main__":
    unittest.main()
