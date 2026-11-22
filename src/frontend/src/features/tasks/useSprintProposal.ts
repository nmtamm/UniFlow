import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import { api, ApiError } from '@/services/api';
import { isTaskConflict, type SprintProposal } from '@/services/api/tasks';
import { useBoardRefresh } from './useBoard';
import { useBoardRequest } from './useBoardRequest';

export function useSprintProposal(memberId: number, onApplied: () => void) {
  const [proposal, setProposal] = useState<SprintProposal>();
  const [stale, setStale] = useState(false);
  const { run, busy, error, clearError } = useBoardRequest(
    'Could not load or apply the sprint proposal. Try again.',
  );
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();

  const reset = () => {
    setProposal(undefined);
    setStale(false);
    clearError();
  };

  const load = async (projectId: number) => {
    setProposal(await api.tasks.createSprintProposal(projectId));
    setStale(false);
  };

  const generate = (projectId: number) =>
    void run(async () => {
      try {
        await load(projectId);
      } catch (error) {
        if (isTaskConflict(error)) await refresh(projectId, { sprints: true });
        throw error;
      }
    });

  const apply = (projectId: number) =>
    void run(async () => {
      if (!proposal || stale) return;
      const refreshBoard = () =>
        refresh(projectId, {
          sprints: true,
          taskIds: proposal.assignments.map(({ task_id }) => task_id),
        });
      try {
        await api.tasks.applySprintProposal(projectId, proposal.proposal_id, {
          sprints: proposal.sprints.map((sprint) =>
            sprint.sprint_id === null ? { ...sprint, name: sprint.name.trim() } : sprint,
          ),
          assignments: proposal.assignments,
        });
      } catch (error) {
        if (!isTaskConflict(error)) throw error;
        setStale(true);
        await refreshBoard();
        try {
          await load(projectId);
        } catch {
          throw new ApiError('The sprint proposal expired. Generate a new proposal to continue.');
        }
        throw new ApiError('The sprint proposal changed. Review the new preview before applying.');
      }
      await refreshBoard();
      showToast('Sprint assignments applied.', 'success');
      onApplied();
    });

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

  return {
    proposal: stale ? undefined : proposal,
    busy,
    error,
    reset,
    generate,
    apply,
    editSprint,
    changeAssignment,
  };
}
