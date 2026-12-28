import asyncio
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.routers import project_router, summary_router, task_router
from app.services.ai.activity import active_requests, track_request
from app.utils.auth_token import get_current_user_id


class AiActivityTests(unittest.IsolatedAsyncioTestCase):
    async def test_reload_during_chat_job_and_duplicate_post(self):
        app = FastAPI()
        for router in (project_router.router, summary_router.router, task_router.router):
            app.include_router(router)
        app.dependency_overrides[get_current_user_id] = lambda: 7
        app.dependency_overrides[summary_router.get_project_ai_caller] = lambda: 7
        app.dependency_overrides[summary_router.get_project_runs] = lambda: None
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            for module, kind, path, handler in (
                (summary_router, "summary", "summarize", "legacy_summarize_project"),
                (task_router, "extract", "extracted-tasks", "legacy_extract_project"),
            ):
                started, finish = asyncio.Event(), asyncio.Event()

                async def delayed(*args):
                    started.set()
                    await finish.wait()
                    return {"project_id": 1, "status": "completed", "message": "Ready"}

                with patch.object(module, "project_byo_enabled", return_value=False), \
                     patch.object(module, handler, new=delayed), \
                     patch.object(task_router, "ExtractionService"):
                    url = f"/7/projects/1/{path}"
                    pending = asyncio.create_task(client.post(url))
                    try:
                        await asyncio.wait_for(started.wait(), timeout=5)
                        snapshot = await client.get("/ai/activity")
                        self.assertEqual(snapshot.json()[0]["kind"], kind)
                        self.assertEqual(snapshot.headers["cache-control"], "no-store")
                        self.assertEqual((await client.post(url)).status_code, 429)
                    finally:
                        finish.set()
                        response = await pending
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual((await client.get("/ai/activity")).json(), [])

    async def test_activity_is_private_and_removed_after_errors(self):
        with self.assertRaises(ValueError):
            with track_request(7, 1, "review", cycle_id="3", target_id="8", mode="polish"):
                self.assertEqual(active_requests(8), [])
                self.assertEqual(active_requests(7)[0]["targetId"], "8")
                with track_request(7, 2, "sprint"):
                    self.assertEqual(len(active_requests(7)), 2)
                raise ValueError
        self.assertEqual(active_requests(7), [])
