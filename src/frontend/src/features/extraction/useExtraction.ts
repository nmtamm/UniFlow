import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, mutationKeys, queryKeys, type Scenario6Key } from '@/services/api';
import type { ExtractedTask } from '@/types';
import { pendingCount } from './logic';

export function useVisibleExtractedTasks() {
  const { isManager, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);
  const query = useQuery({

    queryKey: [...queryKeys.extractedTasks, user_id, scope],
    queryFn: () => {
      console.log('Fetching extracted tasks for user_id:', user_id, 'scope:', scope);
      return api.extraction.listExtractedTasks(user_id, Number(scope))
    },
    enabled: isManager && Number(scope) > 0,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    // refetchOnWindowFocus: true,
  });
  return { ...query, tasks: isManager ? (query.data ?? []) : [] };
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
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      // Confirming a task sends its assignee a notification.
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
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
      api.extraction.updateExtractedTask(
        v.id,
        { assigneeId: v.assigneeid },
        Number(scope),
        user_id,
      ),
    ),
    setDueDate: useExtractionMutation((v: { id: number; dueDate: string | null }) =>
      api.extraction.updateExtractedTask(v.id, { dueDate: v.dueDate }, Number(scope), user_id),
    ),
    discardTask: useExtractionMutation((id: number) =>
      api.extraction.discardExtractedTask(user_id, Number(scope), id),
    ),
    setConfirmed: useExtractionMutation((task: ExtractedTask) =>
      api.extraction.setExtractedConfirmed(user_id, task.id, task.projectId),
    ),
    confirmAll: useExtractionMutation(() =>
      api.extraction.confirmAllExtracted(user_id, Number(scope)),
    ),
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
