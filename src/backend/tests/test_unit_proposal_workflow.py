"""Exercise the real proposal SQL with isolated rows, without writing to SQL Server."""

import sqlite3
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

from fastapi import HTTPException

from app.error.task import TaskError
from app.schemas.sprint import Sprint, SprintProposalItem
from app.schemas.purpose import PurposeProposalItem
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
            CREATE TABLE Sprint(id INT, project_id INT, is_proposed INT, name TEXT DEFAULT 'Plan',
                description TEXT, start_date TEXT DEFAULT '2026-12-01', end_date TEXT DEFAULT '2026-12-08');
            CREATE TABLE Purpose(id INT, description TEXT, project_id INT, is_proposed INT);
            INSERT INTO Temp_Proposal VALUES (1,11,21),(2,12,NULL),(9,19,29);
            INSERT INTO Sprint(id,project_id,is_proposed) VALUES (11,1,0),(12,1,1),(13,1,1),(19,2,1);
            INSERT INTO Purpose VALUES (21,'Review',1,1),(22,'Dev',1,0),(29,'Other',2,1);
            -- Test doubles for the three SQL Server triggers.
            CREATE TRIGGER remove_sprint BEFORE DELETE ON Sprint BEGIN
                UPDATE Temp_Proposal SET sprint_id=NULL WHERE sprint_id=OLD.id;
            END;
            CREATE TRIGGER remove_purpose BEFORE DELETE ON Purpose BEGIN
                UPDATE Temp_Proposal SET purpose_id=NULL WHERE purpose_id=OLD.id;
            END;
            CREATE TRIGGER cleanup AFTER UPDATE ON Temp_Proposal
            WHEN NEW.sprint_id IS NULL AND NEW.purpose_id IS NULL BEGIN
                DELETE FROM Temp_Proposal WHERE rowid=NEW.rowid;
            END;
        """)
        self.repo = OrganizationRepository(connect)
        self.service = OrganizationService(self.repo)
        self.service.get_project_sprints = AsyncMock(side_effect=self.sprints)
        self.tasks = AsyncMock()
        self.items = [
            SimpleNamespace(
                id=i, project_id=1, personal=False, sprint_id=None, purpose_id=None
            )
            for i in (1, 2, 3)
        ]
        self.tasks.get_project_tasks.return_value = self.items

    def sprints(self, project_id):
        return [
            Sprint(
                id=i,
                project_id=project_id,
                is_proposed=temporary,
                name=name,
                description=desc,
                start_date=start,
                end_date=end,
            )
            for i, temporary, name, desc, start, end in self.db.execute(
                "SELECT id,is_proposed,name,description,start_date,end_date FROM Sprint WHERE project_id=?",
                (project_id,),
            )
        ]

    def draft(self, plan):
        data = plan.response()["proposal"]
        model = SprintProposalItem if plan.kind == "sprint" else PurposeProposalItem
        return (
            [SimpleNamespace(**row) for row in data["assignments"]],
            [model(**row) for row in data[plan.kind + "s"]],
        )

    async def test_personal_task_is_hidden_then_cleaned_without_touching_task(self):
        self.items.append(
            SimpleNamespace(
                id=5, project_id=1, personal=True, sprint_id=None, purpose_id=None
            )
        )
        self.db.execute("INSERT INTO Temp_Proposal VALUES (5,12,21)")
        self.db.commit()
        before = self.rows()
        for kind in ("purpose", "sprint"):
            plan = await self.load(kind)
            self.assertNotIn(5, plan.eligible)
            self.assertNotIn(5, plan.pending)
            self.assertNotIn(5, [t.id for t in plan.remaining()])
            self.assertNotIn(
                5,
                [row["task_id"] for row in plan.response()["proposal"]["assignments"]],
            )
            with self.assertRaises(HTTPException):
                await plan.assign({5: 11 if kind == "sprint" else 22}, manual=True)
            with self.assertRaises(HTTPException):
                await plan.save(
                    [SimpleNamespace(task_id=5, sprint_key="12", purpose_key="21")]
                )
        self.assertEqual(self.rows(), before)
        purpose = await self.load("purpose")
        await purpose.save(*self.draft(purpose))
        self.assertIn((5, 12, None), self.rows())
        await (await self.load()).apply()
        self.assertNotIn(5, [row[0] for row in self.rows()])
        self.assertNotIn(
            5,
            [
                call.kwargs["task_id"]
                for call in self.tasks.update_task_sprint_id.await_args_list
            ],
        )
        self.tasks.update_task_purpose_id.assert_not_called()

    async def test_personal_candidates_never_reach_ai_or_return_as_suggestions(self):
        private = SimpleNamespace(
            id=5, project_id=1, personal=True, sprint_id=None, purpose_id=None
        )
        candidates = [self.items[2], private]
        self.service.database_services = Mock()
        self.service.database_services.tasks.get_project_tasks.return_value = candidates
        self.service.external_services = Mock()
        gemini = self.service.external_services.gemini
        for kind, field in [
            ("sprint", "unsprinted_tasks"),
            ("purpose", "unpurposed_tasks"),
        ]:
            plan = await self.load(kind)
            generate = getattr(self.service, f"create_{kind}_proposal")
            invoke = getattr(gemini, f"{kind}_propose")
            await generate(Mock(), 1, [private], list(plan.targets.values()))
            invoke.assert_not_called()
            invoke.return_value = SimpleNamespace(
                proposals=[
                    SimpleNamespace(
                        task_ids=[3, 5],
                        **{kind: SimpleNamespace(id=11 if kind == "sprint" else 22)},
                    )
                ]
            )
            await generate(Mock(), 1, candidates, list(plan.targets.values()))
            self.assertEqual([t.id for t in invoke.call_args.kwargs[field]], [3])
        self.assertIn((3, 11, 22), self.rows())
        self.assertNotIn(5, [row[0] for row in self.rows()])

    async def test_task_becoming_personal_during_generation_is_skipped(self):
        self.service.database_services = Mock()
        self.service.database_services.tasks.get_project_tasks.return_value = self.items
        self.service.external_services = Mock()

        def generate(**kwargs):
            self.items[2].personal = True
            return SimpleNamespace(
                proposals=[
                    SimpleNamespace(task_ids=[3], purpose=SimpleNamespace(id=22))
                ]
            )

        self.service.external_services.gemini.purpose_propose.side_effect = generate
        before = self.rows()
        await self.service.create_purpose_proposal(
            Mock(),
            1,
            [self.items[2]],
            list((await self.load("purpose")).targets.values()),
        )
        self.assertEqual(self.rows(), before)

    async def test_edit_only_changed_fields_and_apply(self):
        for kind, i, field in [("sprint", 12, "name"), ("purpose", 21, "description")]:
            plan = await self.load(kind)
            rows, groups = self.draft(plan)
            if kind == "sprint":
                groups[0].name = "Ignore official edits"
            group = next(g for g in groups if getattr(g, kind + "_id") == i)
            setattr(group, field, "  Revised  ")
            updates = await plan.save(rows, groups)
            self.assertEqual(updates, {i: {field: "Revised"}})
            fresh = await self.load(kind)
            fresh.verify_saved(updates, [])
            self.assertEqual(await fresh.save(*self.draft(fresh)), {})
            await fresh.apply()
            stored = (await self.load(kind)).targets[i]
            self.assertEqual(getattr(stored, field), "Revised")
            self.assertFalse(stored.is_proposed)
        self.assertEqual((await self.load()).targets[11].name, "Plan")

    async def test_remove_preserves_other_axis_and_skips_per_task_writes(self):
        self.db.execute("UPDATE Temp_Proposal SET sprint_id=12 WHERE task_id=1")
        self.db.commit()
        self.service.delete_proposal = AsyncMock()
        for kind, i in [("sprint", 12), ("purpose", 21)]:
            plan = await self.load(kind)
            await plan.save([], [], [i])
            (await self.load(kind)).verify_saved({}, [i])
            if kind == "sprint":
                self.assertEqual(self.rows(), [(1, None, 21), (9, 19, 29)])
            else:
                self.assertEqual(self.rows(), [(9, 19, 29)])
        self.service.delete_proposal.assert_not_awaited()

    async def test_remove_purpose_keeps_sprint_and_empty_sprint_requires_explicit_id(
        self,
    ):
        await (await self.load("purpose")).save([], [], [21])
        self.assertEqual(self.rows()[0], (1, 11, None))
        plan = await self.load()
        rows, _ = self.draft(plan)
        await plan.save(rows, [])
        self.assertIn(13, (await self.load()).targets)
        await plan.save(rows, [], [13])
        self.assertNotIn(13, (await self.load()).targets)

    async def test_reassign_before_remove_then_apply(self):
        plan = await self.load()
        rows, groups = self.draft(plan)
        rows[1].sprint_key = "13"
        await plan.save(rows, [g for g in groups if g.sprint_id != 12], [12])
        self.assertEqual(self.rows()[1], (2, 13, None))
        await (await self.load()).apply()
        self.assertNotIn(12, (await self.load()).targets)

    async def test_reject_invalid_groups_and_protected_removals_before_writes(self):
        plan = await self.load()
        rows, groups = self.draft(plan)
        group = next(g for g in groups if g.sprint_id == 12)
        for patch in [
            {"sprint_id": 19, "sprint_key": "19"},
            {"sprint_key": "13"},
            {"name": " "},
            {"start_date": "2026-12-09"},
            {"end_date": "2026-12-08junk"},
        ]:
            with self.assertRaises(HTTPException):
                await plan.save([], [group.model_copy(update=patch)])
        with self.assertRaises(HTTPException):
            await plan.save([], [group, group])
        plan.protected.add(13)
        for ids in [[11], [19], [13], [12, 12]]:
            with self.assertRaises(HTTPException):
                await plan.save([], [], ids)
        for assignments, kept in [(rows, []), ([], groups), ([], [])]:
            with self.assertRaises(HTTPException):
                await plan.save(assignments, kept, [12])
        self.assertEqual(self.rows(), [(1, 11, 21), (2, 12, None), (9, 19, 29)])

    async def test_detect_failed_update_and_removal(self):
        plan = await self.load()
        with self.assertRaises(HTTPException):
            plan.verify_saved({12: {"name": "Not saved"}}, [])
        with self.assertRaises(HTTPException):
            plan.verify_saved({}, [12])

    async def test_validate_only_used_temporary_groups_before_apply(self):
        plan = await self.load()
        plan.targets[12].name = " "
        with self.assertRaises(HTTPException):
            await plan.apply()
        self.tasks.update_task_sprint_id.assert_not_called()
        plan.targets[12].name = "Valid"
        plan.targets[13].name = " "
        await plan.apply()
        self.assertNotIn(13, (await self.load()).targets)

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
