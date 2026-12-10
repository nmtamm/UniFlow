import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import { api, ApiError } from '@/services/api';
import type { ProposalApplyStatus } from '@/services/api/autoDivision';
import {
  isTaskConflict,
  type PendingProposal,
  type ProposalVersion,
  type PurposeProposalDraft,
  type SprintProposalDraft,
} from '@/services/api/tasks';
import { useBoardRefresh } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import type { SprintSetupValues } from './SprintSetupModals';

type AssignmentProposal = { assignments: Array<{ task_id: number }> };

function setChoice<T extends { task_id: number }>(assignments: T[], choice: T, keep: boolean) {
  if (!keep) return assignments.filter(({ task_id }) => task_id !== choice.task_id);
  return assignments.some(({ task_id }) => task_id === choice.task_id)
    ? assignments.map((item) => (item.task_id === choice.task_id ? choice : item))
    : [...assignments, choice];
}

function useAssignmentProposal<T extends AssignmentProposal>(
  memberId: number,
  projectId: number,
  onApplied: () => void,
  kind: 'sprint' | 'purpose',
  getProposal: (memberId: number, projectId: number) => Promise<PendingProposal<T>>,
  createProposal: (
    memberId: number,
    projectId: number,
    version: ProposalVersion | null,
  ) => Promise<PendingProposal<T>>,
  updateDraft: (
    memberId: number,
    projectId: number,
    version: ProposalVersion | null,
    draft: T,
  ) => Promise<PendingProposal<T>>,
  applyProposal: (
    memberId: number,
    projectId: number,
    proposalId: string,
    revision: number,
  ) => Promise<ProposalApplyStatus>,
) {
  const [applyNotPersisted, setApplyNotPersisted] = useState(false);
  const [pending, setPending] = useState<PendingProposal<T>>();
  const [newTaskIds, setNewTaskIds] = useState<number[]>([]);
  const { run, busy, error, clearError } = useBoardRequest(
    'Could not update pending suggestions. Try again.',
  );
  const refresh = useBoardRefresh(memberId);
  const metadata = { sprints: kind === 'sprint', purposes: kind === 'purpose' };
  const showToast = useToast();
  const proposal = pending?.proposal ?? undefined;
  const version = proposal
    ? { proposal_id: proposal.proposal_id, revision: proposal.revision }
    : null;
  const pendingTaskIds = new Set(proposal?.assignments.map(({ task_id }) => task_id));
  const remainingCount = pending?.remaining_task_count;

  const reset = () => {
    setApplyNotPersisted(false);
    setPending(undefined);
    setNewTaskIds([]);
    clearError();
  };

  const read = async (id: number) => {
    setPending(await getProposal(memberId, id));
    setNewTaskIds([]);
  };

  const runWithReconciliation = (id: number, write: () => Promise<void>) =>
    void run(async () => {
      try {
        await write();
      } catch (error) {
        if (!isTaskConflict(error)) throw error;
        reset();
        await refresh(id, metadata);
        await read(id);
        throw new ApiError('Pending suggestions have changed. Review the latest draft.');
      }
    });

  const stage = (edit: (current: T | undefined) => T | undefined) =>
    runWithReconciliation(projectId, async () => {
      if (!pending || !projectId) return;
      const next = edit(proposal);
      if (!next || next === proposal) return;
      setPending(await updateDraft(memberId, projectId, version, next));
    });

  const generate = (id: number) =>
    runWithReconciliation(id, async () => {
      if (!remainingCount) return;
      const result = await createProposal(memberId, id, version);
      setPending(result);
      setNewTaskIds(
        result.proposal?.assignments
          .map(({ task_id }) => task_id)
          .filter((taskId) => !pendingTaskIds.has(taskId)) ?? [],
      );
    });

  const apply = (id: number) =>
    runWithReconciliation(id, async () => {
      if (!proposal || !version) return;
      setApplyNotPersisted(false);
      const status = await applyProposal(memberId, id, version.proposal_id, version.revision);
      if (status === 'not_persisted' && import.meta.env.MODE !== 'prototype') {
        setApplyNotPersisted(true);
        return;
      }
      if (status === 'persisted') {
        showToast('Assignments applied and saved.', 'success');
      } else {
        showToast('Assignments not saved to the database.', 'warn');
      }
      await refresh(id, { ...metadata, taskIds: [...pendingTaskIds] });
      onApplied();
    });

  return {
    proposal,
    stage,
    busy,
    error,
    reset,
    load: (id: number) => void run(() => read(id)),
    generate,
    apply,
    applyNotPersisted,
    newTaskIds,
    loaded: pending !== undefined,
    remainingCount,
    pendingTaskIds,
  };
}

export function useSprintProposal(
  memberId: number,
  projectId: number,
  onApplied: () => void,
) {
  const { stage, ...request } = useAssignmentProposal<SprintProposalDraft>(
    memberId,
    projectId,
    onApplied,
    'sprint',
    api.autoDivision.getSprintProposal,
    api.autoDivision.createSprintProposal,
    api.autoDivision.saveSprintProposal,
    api.autoDivision.applySprintProposal,
  );

  const editSprint = (key: string, values: SprintSetupValues) =>
    stage(
      (current) =>
        current && {
          ...current,
          sprints: current.sprints.map((sprint) =>
            sprint.sprint_key === key ? { ...sprint, ...values } : sprint,
          ),
        },
    );

  const changeAssignment = (
    id: number,
    key: string,
    target?: SprintProposalDraft['sprints'][number],
  ) =>
    stage((current) => {
      if (!current && !target) return current;
      const sprints = current?.sprints ?? [];
      return {
        sprints:
          target && !sprints.some((item) => item.sprint_key === key)
            ? [...sprints, target]
            : sprints,
        assignments: setChoice(
          current?.assignments ?? [],
          { task_id: id, sprint_key: key || null },
          Boolean(key),
        ),
      };
    });

  const removeSprint = (key: string) =>
    stage((current) => {
      if (!current?.sprints.some((item) => item.sprint_key === key && item.sprint_id === null))
        return current;
      return {
        sprints: current.sprints.filter(({ sprint_key }) => sprint_key !== key),
        assignments: current.assignments.filter(({ sprint_key }) => sprint_key !== key),
      };
    });

  return { ...request, editSprint, removeSprint, changeAssignment };
}

export function usePurposeProposal(
  memberId: number,
  projectId: number,
  onApplied: () => void,
) {
  const { stage, ...request } = useAssignmentProposal<PurposeProposalDraft>(
    memberId,
    projectId,
    onApplied,
    'purpose',
    api.autoDivision.getPurposeProposal,
    api.autoDivision.createPurposeProposal,
    api.autoDivision.savePurposeProposal,
    api.autoDivision.applyPurposeProposal,
  );

  const editPurpose = (key: string, description: string) =>
    stage(
      (current) =>
        current && {
          ...current,
          purposes: current.purposes.map((purpose) =>
            purpose.purpose_key === key ? { ...purpose, description } : purpose,
          ),
        },
    );

  const changeAssignment = (
    id: number,
    key: string,
    target?: PurposeProposalDraft['purposes'][number],
  ) =>
    stage((current) => {
      if (!current && !target) return current;
      const purposes = current?.purposes ?? [];
      return {
        purposes:
          target && !purposes.some((item) => item.purpose_key === key)
            ? [...purposes, target]
            : purposes,
        assignments: setChoice(
          current?.assignments ?? [],
          { task_id: id, purpose_key: key || null },
          Boolean(key),
        ),
      };
    });

  const removePurpose = (key: string) =>
    stage((current) => {
      if (!current?.purposes.some((item) => item.purpose_key === key && item.purpose_id === null))
        return current;
      return {
        purposes: current.purposes.filter(({ purpose_key }) => purpose_key !== key),
        assignments: current.assignments.filter(({ purpose_key }) => purpose_key !== key),
      };
    });

  return { ...request, editPurpose, removePurpose, changeAssignment };
}
