from collections.abc import Callable, Awaitable
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel

from .pending_repository import (
    InMemoryPendingProposalRepository,
    PendingProposalRepository,
    ProposalKind,
    ProposalVersion,
    draft_version,
)


class GenerateProposal(BaseModel):
    expected_proposal: ProposalVersion | None = None


class PendingProposals:
    """Validate and coordinate draft operations without owning stored data."""

    def __init__(
        self, kind: ProposalKind, repository: PendingProposalRepository | None = None
    ):
        self.kind = kind
        self.targets = f"{kind}s"
        self.key = f"{kind}_key"
        self.target_id = f"{kind}_id"
        self._repository = (
            repository
            if repository is not None
            else InMemoryPendingProposalRepository(kind)
        )
        if self._repository.kind != kind:
            raise ValueError("The draft repository must match the proposal kind.")

    def serialized(self):
        return self._repository.serialized()

    def _current(self, project_id, expected):
        draft = self._repository.load_pending_proposal(project_id)
        if draft_version(draft) != expected:
            raise HTTPException(
                409, "Pending suggestions have changed. Review the latest draft."
            )
        return draft

    def response(self, draft, eligible_ids: set[int]):
        assignments = [
            item
            for item in (draft["assignments"] if draft else [])
            if item["task_id"] in eligible_ids
        ]
        remaining = eligible_ids.difference(item["task_id"] for item in assignments)
        if draft is not None:
            draft = {**draft, "assignments": assignments}
        return {
            "proposal": draft,
            "remaining_task_count": len(remaining),
        }

    def read(self, project_id, eligible_ids: set[int]):
        with self.serialized():
            draft = self._repository.load_pending_proposal(project_id)
            return self.response(draft, eligible_ids)

    def pending_task_ids(self, project_id, expected):
        with self.serialized():
            draft = self._current(project_id, expected)
            return (
                {item["task_id"] for item in draft["assignments"]} if draft else set()
            )

    async def assign_manually(
        self,
        project_id: int,
        task_ids: list[int],
        write_tasks: Callable[[], Awaitable[None]],
    ) -> None:
        await self._repository.assign_manually(
            project_id,
            task_ids,
            write_tasks,
        )

    def _save(self, project_id, expected, targets, assignments, eligible_ids):
        draft = self._repository.save_pending_proposal(
            project_id, expected, targets, assignments
        )
        return self.response(draft, eligible_ids)

    def replace(self, project_id, expected, payload, eligible_ids, existing_ids):
        with self.serialized():
            self._current(project_id, expected)
            targets = payload[self.targets]
            known_keys = set()
            for target in targets:
                key = target[self.key]
                target_id = target[self.target_id]
                if not key.strip() or key in known_keys:
                    raise HTTPException(
                        422, "Destination keys must be nonblank and unique."
                    )
                if target_id is not None and target_id not in existing_ids:
                    raise HTTPException(
                        422, "Destination does not belong to this project."
                    )
                known_keys.add(key)

            assignments = []
            seen = set()
            for item in payload["assignments"]:
                task_id, key = item["task_id"], item[self.key]
                if key is None:
                    continue
                if key not in known_keys or task_id in seen:
                    raise HTTPException(422, "Invalid or duplicate task assignment.")
                if task_id not in eligible_ids:
                    raise HTTPException(
                        409, "A task is no longer available for assignment."
                    )
                seen.add(task_id)
                assignments.append(item)
            return self._save(project_id, expected, targets, assignments, eligible_ids)

    def merge(self, project_id, expected, generated, eligible_ids):
        with self.serialized():
            current = self._current(project_id, expected)
            targets = list(current[self.targets]) if current else []
            assignments = [
                item
                for item in (current["assignments"] if current else [])
                if item["task_id"] in eligible_ids
            ]
            assigned_ids = {item["task_id"] for item in assignments}
            added = [
                item
                for item in generated["assignments"]
                if item["task_id"] in eligible_ids
                and item["task_id"] not in assigned_ids
            ]
            if not added:
                return self.response(current, eligible_ids)

            used_keys = {item[self.key] for item in added}
            taken_keys = {target[self.key] for target in targets}
            existing_keys = {
                target[self.target_id]: target[self.key]
                for target in targets
                if target[self.target_id] is not None
            }
            remapped = {}
            for target in generated[self.targets]:
                key, target_id = target[self.key], target[self.target_id]
                if key not in used_keys:
                    continue
                chosen = existing_keys.get(target_id)
                if chosen is None:
                    chosen = key if key not in taken_keys else f"{key}-{uuid4().hex}"
                    targets.append({**target, self.key: chosen})
                    taken_keys.add(chosen)
                    if target_id is not None:
                        existing_keys[target_id] = chosen
                remapped[key] = chosen

            assignments.extend(
                {**item, self.key: remapped[item[self.key]]} for item in added
            )
            return self._save(project_id, expected, targets, assignments, eligible_ids)

    def apply(
        self,
        project_id,
        proposal_id,
        revision,
        *,
        load_eligible_ids: Callable[[], set[int]],
        load_existing_ids: Callable[[], set[int]],
        validate_new_target=None,
    ):
        with self.serialized():
            expected = ProposalVersion(proposal_id=proposal_id, revision=revision)
            draft = self._current(project_id, expected)
            assignments = draft["assignments"]
            if not assignments:
                raise HTTPException(422, "The draft has no assignments to apply.")
            targets = {item[self.key]: item for item in draft[self.targets]}
            keys = {item.get(self.key) for item in assignments}
            if any(not key or key not in targets for key in keys):
                raise HTTPException(
                    422, "Every assignment must refer to a valid destination."
                )

            eligible_ids = load_eligible_ids()
            existing_ids = (
                load_existing_ids()
                if any(targets[key][self.target_id] is not None for key in keys)
                else set()
            )
            stale_keys = {
                key
                for key in keys
                if targets[key][self.target_id] is not None
                and targets[key][self.target_id] not in existing_ids
            }
            remaining = [
                item
                for item in assignments
                if item["task_id"] in eligible_ids and item[self.key] not in stale_keys
            ]
            if len(remaining) != len(assignments):
                self._repository.save_pending_proposal(
                    project_id,
                    expected,
                    [
                        item
                        for item in draft[self.targets]
                        if item[self.key] not in stale_keys
                    ],
                    remaining,
                )
                raise HTTPException(
                    409,
                    "Some pending tasks or destinations changed. Review the updated draft.",
                )

            used_targets = [target for key, target in targets.items() if key in keys]
            if validate_new_target:
                for target in used_targets:
                    if target[self.target_id] is None:
                        validate_new_target(target)
            self._repository.apply_pending_proposal(
                project_id, expected, used_targets, assignments
            )
