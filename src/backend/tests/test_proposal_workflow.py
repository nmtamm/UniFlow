"""Exercise the real proposal SQL with isolated rows, without writing to SQL Server."""

import sqlite3
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

from fastapi import HTTPException

from app.error.task import TaskError
from app.services.tasks.repository import TaskRepository
from app.services.organization.proposals import ProposalPlan
from app.services.organization.repository import OrganizationRepository
from app.services.organization.service import OrganizationService


class ProposalWorkflowTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        uri = f"file:{uuid4().hex}?mode=memory&cache=shared"
        connect = lambda: sqlite3.connect(uri, uri=True)
        self.db = connect()
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE Temp_Proposal(task_id INT NOT NULL, sprint_id INT, purpose_id INT);
            CREATE TABLE Sprint(id INT, project_id INT, is_proposed INT);
            CREATE TABLE Purpose(id INT, description TEXT, project_id INT, is_proposed INT);
            INSERT INTO Temp_Proposal VALUES (1,11,21),(2,12,NULL),(9,19,29);
            INSERT INTO Sprint VALUES (11,1,0),(12,1,1),(13,1,1),(19,2,1);
            INSERT INTO Purpose VALUES (21,'Review',1,1),(22,'Dev',1,0),(29,'Other',2,1);
        """)
        self.repo = OrganizationRepository(connect)
        self.service = OrganizationService(self.repo)
        self.service.get_project_sprints = AsyncMock(
            return_value=[
                SimpleNamespace(id=i, project_id=1, is_proposed=i != 11)
                for i in (11, 12, 13)
            ]
        )
        self.tasks = AsyncMock()
        self.items = [
            SimpleNamespace(id=i, project_id=1, sprint_id=None, purpose_id=None)
            for i in (1, 2, 3)
        ]
        self.tasks.get_project_tasks.return_value = self.items

    async def load(self, kind="sprint"):
        return await ProposalPlan.load(1, kind, self.service, self.tasks)

    def rows(self):
        return self.db.execute(
            "SELECT * FROM Temp_Proposal ORDER BY task_id"
        ).fetchall()

    async def test_failed_read_does_not_look_like_an_empty_project(self):
        self.tasks.get_project_tasks.side_effect = TaskRepository(
            lambda: None
        ).get_project_tasks
        with self.assertRaises(TaskError):
            await self.load()
        self.assertEqual(
            self.db.execute("SELECT COUNT(*) FROM Sprint").fetchone(), (4,)
        )

    async def test_remove_reassign_and_apply_only_project_sprints(self):
        plan = await self.load()
        self.assertEqual([task.id for task in plan.remaining()], [3])
        await plan.save([SimpleNamespace(task_id=2, sprint_key="12")])
        self.assertEqual(self.rows(), [(1, None, 21), (2, 12, None), (9, 19, 29)])
        plan = await self.load()
        await plan.save(
            [SimpleNamespace(task_id=i, sprint_key="12") for i in (1, 2, 3)]
        )
        self.assertEqual(
            self.rows(), [(1, 12, 21), (2, 12, None), (3, 12, None), (9, 19, 29)]
        )
        await (await self.load()).apply()
        self.assertEqual(self.rows(), [(1, None, 21), (9, 19, 29)])
        self.assertEqual(self.tasks.update_task_sprint_id.await_count, 3)
        self.assertEqual(
            self.db.execute("SELECT id,is_proposed FROM Sprint ORDER BY id").fetchall(),
            [(11, 0), (12, 0), (19, 1)],
        )

    async def test_clear_all_then_apply_empty_plan(self):
        await (await self.load("purpose")).save([])
        plan = await self.load("purpose")
        self.assertEqual(plan.response()["remaining_task_count"], 3)
        self.assertEqual(plan.response()["proposal"]["assignments"], [])
        await plan.apply()
        self.tasks.update_task_purpose_id.assert_not_called()
        self.assertEqual(self.rows(), [(1, 11, None), (2, 12, None), (9, 19, 29)])
        self.assertIsNone((await self.load("purpose")).response()["proposal"])

    async def test_manual_wins_and_other_axis_survives(self):
        await (await self.load("purpose")).assign({1: 22}, manual=True)
        self.tasks.update_task_purpose_id.assert_awaited_once_with(
            task_id=1, purpose_id=22
        )
        self.assertEqual(self.rows(), [(1, 11, None), (2, 12, None), (9, 19, 29)])

    async def test_apply_purpose_keeps_sprint_and_foreign_rows(self):
        await (await self.load("purpose")).save(
            [SimpleNamespace(task_id=i, purpose_key="21") for i in (1, 2)]
        )
        await (await self.load("purpose")).apply()
        self.assertEqual(self.rows(), [(1, 11, None), (2, 12, None), (9, 19, 29)])
        self.assertEqual(self.tasks.update_task_purpose_id.await_count, 2)
        self.assertEqual(
            self.db.execute("SELECT is_proposed FROM Purpose WHERE id=21").fetchone(),
            (0,),
        )

    async def test_invalid_input_rejected_before_writes(self):
        before = self.rows()
        for task_id, key, code in [(1, "x", 422), (1, "19", 422), (9, "11", 409)]:
            with self.assertRaises(HTTPException) as exc:
                await (await self.load()).save(
                    [SimpleNamespace(task_id=task_id, sprint_key=key)]
                )
            self.assertEqual(exc.exception.status_code, code)
        self.assertEqual(before, self.rows())

    async def test_stale_apply_does_not_overwrite_manual_work(self):
        self.items[0].sprint_id = 12
        with self.assertRaises(HTTPException) as exc:
            await (await self.load()).apply()
        self.assertEqual(exc.exception.status_code, 409)
        self.tasks.update_task_sprint_id.assert_not_called()
        self.assertEqual(self.rows(), [(1, None, 21), (2, 12, None), (9, 19, 29)])

    async def test_ai_result_excludes_new_manual_and_pending_assignments(self):
        self.service.database_services = Mock()
        self.items[2].purpose_id = 22
        self.service.database_services.tasks.get_project_tasks.return_value = self.items
        self.service.external_services = Mock()
        self.service.external_services.gemini.purpose_propose.return_value = (
            SimpleNamespace(
                proposals=[
                    SimpleNamespace(
                        purpose=SimpleNamespace(id=22), task_ids=[1, 2, 3, 9]
                    )
                ]
            )
        )
        await self.service.create_purpose_proposal(
            Mock(), 1, self.items, await self.service.get_project_purposes(1)
        )
        self.assertEqual(self.rows(), [(1, 11, 21), (2, 12, 22), (9, 19, 29)])
