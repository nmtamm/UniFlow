"""Project-scoped view of one type of pending assignment."""

from collections import defaultdict
from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException

from ...error.task import TaskError
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from ...schemas.task import TaskResponse
from ..tasks.service import TaskService
from .service import OrganizationService

Kind = Literal["sprint", "purpose"]


@dataclass
class ProposalPlan:
    project_id: int
    kind: Kind
    service: OrganizationService
    tasks: TaskService
    targets: dict[int, Sprint | Purpose]
    eligible: dict[int, TaskResponse]
    pending: dict[int, int]
    protected: set[int]

    @classmethod
    async def load(
        cls,
        project_id: int,
        kind: Kind,
        service: OrganizationService,
        tasks: TaskService,
    ):
        sprint = kind == "sprint"
        groups = (
            await service.get_project_sprints(project_id)
            if sprint
            else await service.get_project_purposes(project_id)
        )
        rows = await service.get_proposal_assignments(
            sprint_id=sprint, purpose_id=not sprint
        )
        project_tasks = await tasks.get_project_tasks(project_id)
        if groups is None or rows is None or project_tasks is None:
            raise HTTPException(503, "Could not load project assignments.")

        targets = {
            group.id: group for group in groups if group.project_id == project_id
        }
        field = f"{kind}_id"
        by_id = {t.id: t for t in project_tasks if t.project_id == project_id}
        eligible = {i: t for i, t in by_id.items() if getattr(t, field) is None}
        protected = {
            getattr(t, field) for t in by_id.values() if getattr(t, field) is not None
        }
        pending = {}
        # The existing SQL reads all projects. Never include foreign tasks in a write.
        for row in rows:
            task_id, target = row["task_id"], row[field]
            if target is None:
                continue
            if task_id not in by_id:
                protected.add(target)
                continue
            if target not in targets or task_id in pending:
                raise HTTPException(
                    409, "Invalid or duplicate assignment in this project."
                )
            pending[task_id] = target

        return cls(
            project_id, kind, service, tasks, targets, eligible, pending, protected
        )

    def remaining(self):
        return [task for i, task in self.eligible.items() if i not in self.pending]

    def response(self):
        key = f"{self.kind}_key"
        assignments = [
            {"task_id": i, key: str(target)}
            for i, target in self.pending.items()
            if i in self.eligible
        ]
        used = set(self.pending.values())
        groups = [
            {
                **group.model_dump(exclude={"project_id", "id"}),
                key: str(group.id),
                f"{self.kind}_id": group.id,
            }
            for group in self.targets.values()
            if group.is_proposed or group.id in used
        ]
        return {
            "proposal": (
                {
                    "proposal_id": f"{self.kind}-{self.project_id}",
                    "revision": 1,
                    f"{self.kind}s": groups,
                    "assignments": assignments,
                }
                if groups or assignments
                else None
            ),
            "remaining_task_count": len(self.remaining()),
        }

    def validate(self, choices: dict[int, int]):
        if choices.keys() - self.eligible.keys():
            raise HTTPException(409, "One or more tasks are no longer available.")
        if set(choices.values()) - self.targets.keys():
            raise HTTPException(422, f"Invalid {self.kind} for this project.")

    async def clear(self, task_id: int):
        await self.service.delete_proposal(
            task_id=task_id,
            sprint=self.kind == "sprint",
            purpose=self.kind == "purpose",
        )

    async def save(self, assignments):
        choices = {}
        seen = set()
        for assignment in assignments:
            task_id = assignment.task_id
            if task_id in seen:
                raise HTTPException(422, "A task can only be assigned once.")
            seen.add(task_id)
            key = getattr(assignment, f"{self.kind}_key")
            if key is None:
                continue
            if not key.isascii() or not key.isdecimal() or len(key) > 10:
                raise HTTPException(422, f"Invalid {self.kind} key.")
            choices[task_id] = int(key)
        self.validate(choices)

        changes = defaultdict(list)
        for task_id, target in choices.items():
            if self.pending.get(task_id) != target:
                changes[target].append(task_id)
        for target, ids in changes.items():
            await self.service.add_or_update_proposal(
                sprint_id=target if self.kind == "sprint" else None,
                purpose_id=target if self.kind == "purpose" else None,
                task_ids=ids,
            )
        for task_id in self.pending.keys() - choices.keys():
            await self.clear(task_id)

    async def assign(self, choices: dict[int, int], *, manual: bool):
        self.validate(choices)
        if manual and any(self.targets[i].is_proposed for i in choices.values()):
            raise HTTPException(
                422, "Choose a confirmed destination for manual assignment."
            )
        for task_id, target in choices.items():
            try:
                if self.kind == "sprint":
                    await self.tasks.update_task_sprint_id(
                        task_id=task_id, sprint_id=target
                    )
                else:
                    await self.tasks.update_task_purpose_id(
                        task_id=task_id, purpose_id=target
                    )
            except TaskError as exc:
                raise HTTPException(exc.status_code, exc.detail) from exc
            if task_id in self.pending:
                await self.clear(task_id)

    async def apply(self):
        stale = self.pending.keys() - self.eligible.keys()
        if stale:
            # An external assignment wins. Discard only obsolete suggestions before reload.
            for task_id in stale:
                await self.clear(task_id)
            raise HTTPException(
                409, "Assignments changed. Review the remaining suggestions."
            )

        await self.assign(self.pending, manual=False)
        used = set(self.pending.values())
        proposed = {i for i, group in self.targets.items() if group.is_proposed}
        unused = sorted(proposed - used - self.protected)
        if self.kind == "sprint":
            for i in proposed & used:
                await self.service.update_sprint_proposed_status(
                    sprint_id=i, is_proposed=False
                )
            if unused:
                await self.service.clean_up_sprints(unused)
        else:
            for i in proposed & used:
                await self.service.update_purpose_proposed_status(
                    purpose_id=i, is_proposed=False
                )
            if unused:
                await self.service.clean_up_purposes(unused)
