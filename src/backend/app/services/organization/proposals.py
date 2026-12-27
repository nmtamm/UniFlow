"""Project-scoped view of one type of pending assignment."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Literal

from fastapi import HTTPException

from ...error.task import TaskError
from ...schemas.purpose import Purpose
from ...schemas.sprint import Sprint
from ...schemas.task import TaskResponse
from ..tasks.service import TaskService
from .service import OrganizationService, is_divisible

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
    personal_pending: set[int]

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
        eligible = {i: t for i, t in by_id.items() if is_divisible(t, sprint=sprint)}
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

        # Keep GET read-only. Quarantine legacy personal rows until the next write.
        personal_pending = {i for i in pending if by_id[i].personal}
        for i in personal_pending:
            del pending[i]
        return cls(
            project_id,
            kind,
            service,
            tasks,
            targets,
            eligible,
            pending,
            protected,
            personal_pending,
        )

    async def clear_personal_pending(self):
        for task_id in self.personal_pending:
            await self.clear(task_id)
        self.personal_pending.clear()

    def remaining(self):
        return [task for i, task in self.eligible.items() if i not in self.pending]

    def validate_generated(self, result):
        """Check all generated groups before the first draft write."""
        available = {task.id for task in self.remaining()}
        if not result.proposals:
            raise HTTPException(422, "Empty proposal.")
        for proposal in result.proposals:
            group = proposal.sprint if self.kind == "sprint" else proposal.purpose
            if group.project_id is not None and group.project_id != self.project_id:
                raise HTTPException(422, "Proposal belongs to another project.")
            if group.id is None:
                self._validate_group(group)
            elif group.id not in self.targets:
                raise HTTPException(422, "Unknown proposal group.")
            task_ids = set(proposal.task_ids)
            if not task_ids or len(task_ids) != len(proposal.task_ids) or not task_ids <= available:
                raise HTTPException(422, "Invalid or duplicate task in proposal.")
            available.difference_update(task_ids)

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

    def _validate_group(self, group):
        if self.kind == "purpose":
            if not group.description.strip():
                raise HTTPException(422, "Purpose name is required.")
            return
        if not 1 <= len(group.name.strip()) <= 100:
            raise HTTPException(422, "Sprint name must contain 1 to 100 characters.")
        for value in (group.start_date, group.end_date):
            try:
                if date.fromisoformat(value).isoformat() != value:
                    raise ValueError
            except ValueError:
                raise HTTPException(422, "Use YYYY-MM-DD for sprint dates.") from None
        OrganizationService.validate_sprint_dates(group.start_date, group.end_date)

    def _collect_group_updates(self, groups, removed):
        seen = set()
        updates = {}
        # Repository builds column names dynamically. Only use these literal fields.
        fields = (
            ("name", "description", "start_date", "end_date")
            if self.kind == "sprint"
            else ("description",)
        )
        for item in groups:
            i = getattr(item, f"{self.kind}_id")
            if (
                not i
                or i < 1
                or getattr(item, f"{self.kind}_key") != str(i)
                or i in seen
                or i in removed
            ):
                raise HTTPException(422, "Invalid, duplicate or removed group.")
            seen.add(i)
            current = self.targets.get(i)
            if not current:
                raise HTTPException(409, "Group no longer available in this project.")
            if not current.is_proposed:
                continue
            changes = {}
            for field in fields:
                old, new = getattr(current, field), getattr(item, field)
                if field in ("name", "description"):
                    new = (new or "").strip()
                    old = (old or "").strip()
                if new != old:
                    changes[field] = new
            if changes:
                self._validate_group(current.model_copy(update=changes))
                updates[i] = changes
        return updates

    def verify_saved(self, updates, removed_ids):
        if set(removed_ids) & (self.targets.keys() | set(self.pending.values())):
            raise HTTPException(409, "Group removal could not be confirmed.")
        for i, changes in updates.items():
            group = self.targets.get(i)
            if (
                not group
                or not group.is_proposed
                or any(
                    getattr(group, field) != value for field, value in changes.items()
                )
            ):
                raise HTTPException(409, "Group update could not be confirmed.")

    async def save(self, assignments, groups=(), removed_ids=()):
        removed = set(removed_ids)
        if len(removed) != len(removed_ids):
            raise HTTPException(422, "Duplicate removal request.")
        for i in removed:
            if (
                i not in self.targets
                or not self.targets[i].is_proposed
                or i in self.protected
            ):
                raise HTTPException(409, "Group is unavailable or in use.")
        updates = self._collect_group_updates(groups, removed)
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
        if removed & set(choices.values()):
            raise HTTPException(422, "Cannot assign to a removed group.")
        # A stale removal must not silently clear or rewrite unrelated rows.
        if removed and (
            updates
            or any(
                choices.get(i) != target
                for i, target in self.pending.items()
                if target not in removed
            )
            or choices.keys() - self.pending.keys()
        ):
            raise HTTPException(
                409, "Review changed assignments before removing a group."
            )

        await self.clear_personal_pending()
        for i, fields in updates.items():
            if self.kind == "sprint":
                await self.service.update_sprint_record(i, fields)
            else:
                await self.service.update_purpose_record(i, fields)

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
            if self.pending[task_id] not in removed:
                await self.clear(task_id)
        # SQL Server delete triggers clear only the removed axis and clean empty rows.
        if removed:
            if self.kind == "sprint":
                await self.service.clean_up_sprints(sorted(removed))
            else:
                await self.service.clean_up_purposes(sorted(removed))
        return updates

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
        await self.clear_personal_pending()
        stale = self.pending.keys() - self.eligible.keys()
        if stale:
            # An external assignment wins. Discard only obsolete suggestions before reload.
            for task_id in stale:
                await self.clear(task_id)
            raise HTTPException(
                409, "Assignments changed. Review the remaining suggestions."
            )

        used = set(self.pending.values())
        proposed = {i for i, group in self.targets.items() if group.is_proposed}
        for i in proposed & used:
            self._validate_group(self.targets[i])
        await self.assign(self.pending, manual=False)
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
