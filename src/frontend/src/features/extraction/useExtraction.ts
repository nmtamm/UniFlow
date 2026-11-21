import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, mutationKeys, queryKeys, type Scenario6Key } from '@/services/api';
import type { ExtractedTask } from '@/types';
import { pendingCount, visibleExtractedTasks } from './logic';

export function useVisibleExtractedTasks() {
  const { role, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds, scope } = useProjectScope(user_id);
  const query = useQuery({
    queryKey: queryKeys.extractedTasks,
    queryFn: () => api.extraction.listExtractedTasks(user_id, Number(scope)),
  });
  const tasks = useMemo(
    () => visibleExtractedTasks(query.data ?? [], { role, memberId: member.id, projectIds }),
    [query.data, role, member.id, projectIds],
  );
  return { ...query, tasks };
}

/** Count for the "Task extraction" nav badge. */
export function useExtractionBadge(): number {
  const { role } = useRole();
  const { tasks } = useVisibleExtractedTasks();
  return pendingCount(tasks, role);
}

export function useSummaries() {
  return useQuery({ queryKey: queryKeys.summaries, queryFn: api.extraction.listSummaries });
}

/** Wraps an extraction mutation so it refreshes the extracted task list and tasks board. */
export function useExtractionMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      // Confirming a task sends its assignee a notification.
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
    },
  });
}

export function useExtractedTaskActions() {
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);
  return {
    updateTask: useExtractionMutation(
      (v: {
        id: number;
        title?: string;
        description?: string;
        assigneeId?: number | null;
        dueDate?: string | null;
        purpose_id?: number | null;
        sprint_id?: number | null;
      }) => api.extraction.updateExtractedTask(v.id, v, Number(scope), user_id),
    ),
    setAssignee: useExtractionMutation((v: { id: number; assigneeid: number }) =>
      api.extraction.setExtractedAssignee(v.id, v.assigneeid, Number(scope)),
    ),
    setDueDate: useExtractionMutation((v: { id: number; dueDate: string | null }) =>
      api.extraction.setExtractedDueDate(user_id, v.id, v.dueDate, Number(scope)),
    ),
    discardTask: useExtractionMutation((id: number) => api.extraction.discardExtractedTask(user_id, Number(scope), id)),
    setConfirmed: useExtractionMutation((task: ExtractedTask) =>
      api.extraction.setExtractedConfirmed(user_id, task.id, !task.confirmed, Number(scope)),
    ),
    setReady: useExtractionMutation((task: ExtractedTask) =>
      api.extraction.setMemberReady(user_id, task.id, !task.memberReady, Number(scope)),
    ),
    confirmAll: useExtractionMutation(api.extraction.confirmAllExtracted),
    setScenario: useExtractionMutation((scenario: Scenario6Key) =>
      api.extraction.setScenario6Preset(scenario),
    ),
  };
}

/** Raw message sync. Every Fetch button shares this mutation key so they all spin together. */
export function useFetchMessages() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: mutationKeys.fetchMessages,
    mutationFn: api.extraction.fetchMessages,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.summaries }),
  });
}

export function useIsFetchingMessages(): boolean {
  return useIsMutating({ mutationKey: mutationKeys.fetchMessages }) > 0;
}
