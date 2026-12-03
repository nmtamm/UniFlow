"""Persistence boundary for organization drafts and their in-process simulation."""

from collections.abc import Callable, Iterator, Set
from contextlib import AbstractContextManager, contextmanager
from copy import deepcopy
from threading import RLock
from typing import Any, Literal, Protocol
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, Field

ProposalKind = Literal["sprint", "purpose"]
Draft = dict[str, Any]
DraftRows = list[dict[str, Any]]


class ProposalVersion(BaseModel):
    proposal_id: str
    revision: int = Field(gt=0)


def draft_version(draft: Draft | None) -> ProposalVersion | None:
    if draft is None:
        return None
    return ProposalVersion(proposal_id=draft["proposal_id"], revision=draft["revision"])


class PendingProposalRepository(Protocol):
    """One store per assignment kind, scoped by project ID."""

    kind: ProposalKind

    def serialized(self) -> AbstractContextManager[None]: ...
    def load_pending_proposal(self, project_id: int) -> Draft | None: ...
    def simulated_task_ids(self, project_id: int) -> set[int]: ...
    def save_pending_proposal(
        self,
        project_id: int,
        expected: ProposalVersion | None,
        targets: DraftRows,
        assignments: DraftRows,
    ) -> Draft: ...
    def assign_manually(
        self, project_id: int, task_ids: list[int], write_tasks: Callable[[], None]
    ) -> None: ...
    def apply_pending_proposal(
        self,
        project_id: int,
        expected: ProposalVersion,
        targets: DraftRows,
        assignments: DraftRows,
    ) -> None: ...


class InMemoryPendingProposalRepository:
    def __init__(self, kind: ProposalKind):
        self.kind = kind
        self._drafts: dict[int, Draft] = {}
        self.simulated_targets: dict[int, dict[str, dict[str, Any]]] = {}
        self.simulated_assignments: dict[int, dict[int, int | str]] = {}
        self._lock = RLock()

    @contextmanager
    def serialized(self) -> Iterator[None]:
        with self._lock:
            yield

    def load_pending_proposal(self, project_id: int) -> Draft | None:
        # SQL: return load_pending_proposal(project_id, self.kind)
        # Read the complete persisted draft, including ID and revision.
        with self.serialized():
            return deepcopy(self._drafts.get(project_id))

    def simulated_task_ids(self, project_id: int) -> set[int]:
        # The SQL adapter can return an empty set once Apply updates Task.
        with self.serialized():
            return set(self.simulated_assignments.get(project_id, {}))

    def _require_current(
        self, project_id: int, expected: ProposalVersion | None
    ) -> Draft | None:
        current = self._drafts.get(project_id)
        if draft_version(current) != expected:
            raise HTTPException(409, "Pending suggestions have changed. Review the latest draft.")
        return current

    def save_pending_proposal(
        self,
        project_id: int,
        expected: ProposalVersion | None,
        targets: DraftRows,
        assignments: DraftRows,
    ) -> Draft:
        # SQL: return save_pending_proposal(project_id, self.kind, expected, targets, assignments)
        # Compare and update the version atomically. The service supplies the
        # full validated draft for both manual edits and merged AI output.
        with self.serialized():
            current = self._require_current(project_id, expected)
            draft = {
                "proposal_id": current["proposal_id"] if current else f"{self.kind}-prop-{uuid4().hex}",
                "revision": current["revision"] + 1 if current else 1,
                f"{self.kind}s": targets,
                "assignments": assignments,
            }
            self._drafts[project_id] = deepcopy(draft)
            return draft

    def assign_manually(
        self, project_id: int, task_ids: list[int], write_tasks: Callable[[], None]
    ) -> None:
        # The SQL adapter can call write_tasks alone once the direct assignment
        # repository performs draft cleanup on its own transaction cursor.
        with self.serialized():
            write_tasks()
            self.remove_tasks_from_pending_proposal(project_id, set(task_ids))

    def remove_tasks_from_pending_proposal(
        self, project_id: int, task_ids: Set[int]
    ) -> None:
        # The SQL equivalent belongs in repository.py on the same cursor as
        # the direct task assignment, before commit. This is the RAM fallback
        # that runs after that assignment has committed.
        with self.serialized():
            current = self._drafts.get(project_id)
            if current is None:
                return
            remaining = [
                item for item in current["assignments"] if item["task_id"] not in task_ids
            ]
            if len(remaining) != len(current["assignments"]):
                self._drafts[project_id] = {
                    **current,
                    "assignments": remaining,
                    "revision": current["revision"] + 1,
                }

    def apply_pending_proposal(
        self,
        project_id: int,
        expected: ProposalVersion,
        targets: DraftRows,
        assignments: DraftRows,
    ) -> None:
        # SQL: apply_pending_proposal(project_id, self.kind, expected, targets, assignments)
        # Recheck the revision and SQL task eligibility, write the assignments,
        # and delete the draft in one transaction.
        with self.serialized():
            self._require_current(project_id, expected)
            key_field = f"{self.kind}_key"
            id_field = f"{self.kind}_id"
            created = {}
            target_ids = {}
            for target in targets:
                target_id = target[id_field]
                if target_id is None:
                    target_id = f"sim-{uuid4().hex}"
                    created[target_id] = {**target, id_field: target_id}
                target_ids[target[key_field]] = target_id

            assigned = {item["task_id"]: target_ids[item[key_field]] for item in assignments}
            self.simulated_targets.setdefault(project_id, {}).update(created)
            self.simulated_assignments.setdefault(project_id, {}).update(assigned)
            del self._drafts[project_id]
