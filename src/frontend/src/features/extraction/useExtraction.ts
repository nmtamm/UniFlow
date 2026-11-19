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
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds, scope } = useProjectScope(clean_user_id || '');
  const query = useQuery({
    queryKey: queryKeys.extractedTasks,
    queryFn: () => api.extraction.listExtractedTasks(Number(scope)),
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
  return {
    updateTask: useExtractionMutation(
      (v: {
        id: number | string;
        title?: string;
        description?: string;
        assigneeId?: string | null;
        dueDate?: string | null;
      }) => api.extraction.updateExtractedTask(v.id, v),
    ),
    setAssignee: useExtractionMutation(
      (v: { id: number | string; assigneeId: string | null }) =>
        api.extraction.setExtractedAssignee(v.id, v.assigneeId),
    ),
    setDueDate: useExtractionMutation(
      (v: { id: number | string; dueDate: string | null }) =>
        api.extraction.setExtractedDueDate(v.id, v.dueDate),
    ),
    discardTask: useExtractionMutation((id: number | string) =>
      api.extraction.discardExtractedTask(id),
    ),
    setConfirmed: useExtractionMutation((task: ExtractedTask) =>
      api.extraction.setExtractedConfirmed(task.id, !task.confirmed),
    ),
    setReady: useExtractionMutation((task: ExtractedTask) =>
      api.extraction.setMemberReady(task.id, !task.memberReady),
    ),
    confirmAll: useExtractionMutation(api.extraction.confirmAllExtracted),
    autoAssign: useExtractionMutation(api.extraction.autoAssignExtracted),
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
