import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import { api, ApiError } from '@/services/api';
import { isTaskConflict, type PurposeProposal, type SprintProposal } from '@/services/api/tasks';
import { useBoardRefresh } from './useBoard';
import { useBoardRequest } from './useBoardRequest';

type AssignmentProposal = { proposal_id: string; assignments: Array<{ task_id: number }> };

function useAssignmentProposal<T extends AssignmentProposal>(
  memberId: number,
  onApplied: () => void,
  type: 'sprint' | 'purpose',
  createProposal: (projectId: number) => Promise<T>,
  saveProposal: (projectId: number, proposal: T) => Promise<void>,
) {
  const [proposal, setProposal] = useState<T>();
  const { run, busy, error, clearError } = useBoardRequest(
    `Could not load or apply the ${type} proposal. Try again.`,
  );
  const refresh = useBoardRefresh(memberId);
  const metadata = { sprints: type === 'sprint', purposes: type === 'purpose' };
  const showToast = useToast();

  const reset = () => {
    setProposal(undefined);
    clearError();
  };

  const load = async (projectId: number) => {
    setProposal(await createProposal(projectId));
  };

  const generate = (projectId: number) =>
    void run(async () => {
      try {
        await load(projectId);
      } catch (error) {
        if (isTaskConflict(error)) await refresh(projectId, metadata);
        throw error;
      }
    });

  const apply = (projectId: number) =>
    void run(async () => {
      if (!proposal) return;
      const refreshBoard = () =>
        refresh(projectId, {
          ...metadata,
          taskIds: proposal.assignments.map(({ task_id }) => task_id),
        });
      try {
        await saveProposal(projectId, proposal);
      } catch (error) {
        if (!isTaskConflict(error)) throw error;
        setProposal(undefined);
        await refreshBoard();
        try {
          await load(projectId);
        } catch {
          throw new ApiError(`The ${type} proposal expired. Generate a new proposal to continue.`);
        }
        throw new ApiError(`The ${type} proposal changed. Review the new preview before applying.`);
      }
      await refreshBoard();
      showToast(`${type === 'sprint' ? 'Sprint' : 'Purpose'} assignments applied.`, 'success');
      onApplied();
    });

  return { proposal, setProposal, busy, error, reset, generate, apply };
}

export function useSprintProposal(memberId: number, onApplied: () => void) {
  const { setProposal, ...request } = useAssignmentProposal<SprintProposal>(
    memberId,
    onApplied,
    'sprint',
    api.tasks.createSprintProposal,
    (projectId, proposal) =>
      api.tasks.applySprintProposal(projectId, proposal.proposal_id, {
        sprints: proposal.sprints.map((sprint) =>
          sprint.sprint_id === null ? { ...sprint, name: sprint.name.trim() } : sprint,
        ),
        assignments: proposal.assignments,
      }),
  );

  const editSprint = (key: string, field: 'name' | 'start_date' | 'end_date', value: string) => {
    setProposal(
      (current) =>
        current && {
          ...current,
          sprints: current.sprints.map((sprint) =>
            sprint.sprint_key === key ? { ...sprint, [field]: value } : sprint,
          ),
        },
    );
  };

  const changeAssignment = (id: number, key: string) => {
    setProposal(
      (current) =>
        current && {
          ...current,
          assignments: current.assignments.map((assignment) =>
            assignment.task_id === id ? { ...assignment, sprint_key: key || null } : assignment,
          ),
        },
    );
  };

  return { ...request, editSprint, changeAssignment };
}

export function usePurposeProposal(memberId: number, onApplied: () => void) {
  const { setProposal, ...request } = useAssignmentProposal<PurposeProposal>(
    memberId,
    onApplied,
    'purpose',
    api.tasks.createPurposeProposal,
    (projectId, proposal) =>
      api.tasks.applyPurposeProposal(projectId, proposal.proposal_id, {
        purposes: proposal.purposes.map((purpose) =>
          purpose.purpose_id === null
            ? { ...purpose, description: purpose.description.trim() }
            : purpose,
        ),
        assignments: proposal.assignments,
      }),
  );

  const editPurpose = (key: string, description: string) =>
    setProposal(
      (current) =>
        current && {
          ...current,
          purposes: current.purposes.map((purpose) =>
            purpose.purpose_key === key ? { ...purpose, description } : purpose,
          ),
        },
    );

  const changeAssignment = (id: number, key: string) =>
    setProposal(
      (current) =>
        current && {
          ...current,
          assignments: current.assignments.map((assignment) =>
            assignment.task_id === id ? { ...assignment, purpose_key: key || null } : assignment,
          ),
        },
    );

  return { ...request, editPurpose, changeAssignment };
}
