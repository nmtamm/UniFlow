import { useRef, useState } from 'react';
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
  const [generating, setGenerating] = useState(false);
  const [applyNotPersisted, setApplyNotPersisted] = useState(false);
  const [pending, setPending] = useState<PendingProposal<T>>();
  const [newTaskIds, setNewTaskIds] = useState<number[]>([]);
  const { run, busy, error, clearError } = useBoardRequest(
    'Could not update pending suggestions. Try again.',
  );
  const refresh = useBoardRefresh(memberId);
  const metadata = { sprints: kind === 'sprint', purposes: kind === 'purpose' };
  const showToast = useToast();
  const [preview, setPreview] = useState<T>();
  const latest = useRef<T | undefined>(undefined);
  const proposal = preview ?? pending?.proposal ?? undefined;
  const saved = pending?.proposal;
  const version = saved
    ? { proposal_id: saved.proposal_id, revision: saved.revision }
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

  const reconcile = async (id: number) => {
    reset();
    await refresh(id, metadata);
    await read(id);
    throw new ApiError('Pending suggestions have changed. Review the latest draft.');
  };

  const runWithReconciliation = (id: number, write: () => Promise<void>) =>
    void run(async () => {
      try {
        await write();
      } catch (error) {
        if (!isTaskConflict(error)) throw error;
        await reconcile(id);
      }
    });

  // Modal edits wait for confirmation. Ordinary failures stay in the editor.
  const saveConfirmed = async (draft: T) => {
    if (busy || latest.current || !version) throw new ApiError('Wait for the draft to finish saving.');
    try {
      setPending(await updateDraft(memberId, projectId, version, draft));
      clearError();
    } catch (error) {
      if (!isTaskConflict(error)) throw error;
      await run(() => reconcile(projectId));
    }
  };

  const stage = (edit: (current: T | undefined) => T | undefined) => {
    if (!pending || !projectId || (busy && !latest.current)) return;
    const current = latest.current ?? proposal;
    const next = edit(current);
    if (!next || next === current) return;

    // Each edit includes the entire draft. Keep only the newest queued snapshot.
    const saving = Boolean(latest.current);
    latest.current = next;
    setPreview(next);
    if (saving) return;

    void run(async () => {
      let expected = version;
      try {
        while (latest.current) {
          const draft = latest.current;
          const result = await updateDraft(memberId, projectId, expected, draft);
          if (latest.current === draft) {
            setPending(result);
            break;
          }
          const confirmed = result.proposal;
          expected = confirmed
            ? { proposal_id: confirmed.proposal_id, revision: confirmed.revision }
            : null;
        }
      } catch (error) {
        // A timed-out write may have reached the server. Reload before allowing Apply.
        reset();
        if (isTaskConflict(error)) await refresh(projectId, metadata);
        await read(projectId);
        throw new ApiError('Could not save all changes. Review the reloaded draft.');
      } finally {
        latest.current = undefined;
        setPreview(undefined);
      }
    });
  };

  const generate = (id: number) =>
    runWithReconciliation(id, async () => {
      setGenerating(true);
      try {
        const result = await createProposal(memberId, id, version);
        setPending(result);
        setNewTaskIds(
          result.proposal?.assignments
            .map(({ task_id }) => task_id)
            .filter((taskId) => !pendingTaskIds.has(taskId)) ?? [],
        );
      } finally {
        setGenerating(false);
      }
    });

  const apply = (id: number) =>
    runWithReconciliation(id, async () => {
      if (!proposal || !version) return;
      setApplyNotPersisted(false);
      const status = await applyProposal(memberId, id, version.proposal_id, version.revision);
      if (status === 'not_persisted') {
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
    saveConfirmed,
    saving: preview !== undefined && pending !== undefined,
    busy: busy && (preview === undefined || pending === undefined),
    error,
    reset,
    load: (id: number) => void run(() => read(id)),
    generate,
    generating,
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
  const { stage, saveConfirmed, ...request } = useAssignmentProposal<SprintProposalDraft>(
    memberId,
    projectId,
    onApplied,
    'sprint',
    api.autoDivision.getSprintProposal,
    api.autoDivision.createSprintProposal,
    api.autoDivision.saveSprintProposal,
    api.autoDivision.applySprintProposal,
  );

  const editSprint = async (key: string, values: SprintSetupValues) => {
    const current = request.proposal;
    const item = current?.sprints.find((group) => group.sprint_key === key && group.is_proposed === true);
    if (!current || !item?.sprint_id) throw new ApiError('This suggestion is no longer available.');
    if (item.name === values.name && (item.description ?? '') === values.description &&
        item.start_date === values.start_date && item.end_date === values.end_date) return;
    await saveConfirmed({
      sprints: current.sprints.map((group) => group === item ? { ...group, ...values } : group),
      assignments: current.assignments,
    });
  };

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

  const removeSprint = async (key: string) => {
    const current = request.proposal;
    const item = current?.sprints.find((group) => group.sprint_key === key && group.is_proposed === true);
    if (!current || !item?.sprint_id) throw new ApiError('This suggestion is no longer available.');
    await saveConfirmed({
      removed_sprint_ids: [item.sprint_id],
      sprints: current.sprints.filter((group) => group !== item),
      assignments: current.assignments.filter((row) => row.sprint_key !== key),
    });
  };

  return { ...request, editSprint, removeSprint, changeAssignment };
}

export function usePurposeProposal(
  memberId: number,
  projectId: number,
  onApplied: () => void,
) {
  const { stage, saveConfirmed, ...request } = useAssignmentProposal<PurposeProposalDraft>(
    memberId,
    projectId,
    onApplied,
    'purpose',
    api.autoDivision.getPurposeProposal,
    api.autoDivision.createPurposeProposal,
    api.autoDivision.savePurposeProposal,
    api.autoDivision.applyPurposeProposal,
  );

  const editPurpose = async (key: string, description: string) => {
    const current = request.proposal;
    const item = current?.purposes.find((group) => group.purpose_key === key && group.is_proposed === true);
    if (!current || !item?.purpose_id) throw new ApiError('This suggestion is no longer available.');
    if (item.description === description) return;
    await saveConfirmed({
      purposes: current.purposes.map((group) => group === item ? { ...group, description } : group),
      assignments: current.assignments,
    });
  };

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

  const removePurpose = async (key: string) => {
    const current = request.proposal;
    const item = current?.purposes.find((group) => group.purpose_key === key && group.is_proposed === true);
    if (!current || !item?.purpose_id) throw new ApiError('This suggestion is no longer available.');
    await saveConfirmed({
      removed_purpose_ids: [item.purpose_id],
      purposes: current.purposes.filter((group) => group !== item),
      assignments: current.assignments.filter((row) => row.purpose_key !== key),
    });
  };

  return { ...request, editPurpose, removePurpose, changeAssignment };
}
