import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, mutationKeys, queryKeys, type Scenario6Key } from '@/services/api';
import type { ExtractedTask, ExtractionStatusResponse, JobStatus } from '@/types';
import { pendingCount } from './logic';
import { useMemo, useRef, useEffect } from 'react';
import { useToast } from '@/hooks/useToast';
import { extractTaskRequest } from '@/services/api/extraction';

export function useExtractionStatus() {
  const { isManager, member } = useRole();
  const userId = member?.id;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }

  const { scope } = useProjectScope(userId);
  const projectId = scope ? Number(scope) : 0;
  const enabled = Number.isInteger(projectId) && projectId > 0;

  const queryClient = useQueryClient();
  const showToast = useToast();

  const statusKey = useMemo(
    () => queryKeys.extractionStatus(projectId),
    [projectId],
  );

  const { data: jobStatus } = useQuery<ExtractionStatusResponse | null>({
    queryKey: statusKey,
    queryFn: () =>
      queryClient.getQueryData<ExtractionStatusResponse>(statusKey) ?? null,
    initialData: () =>
      queryClient.getQueryData<ExtractionStatusResponse>(statusKey) ?? null,
    enabled: false,
    staleTime: Infinity,
  });

  // React to SSE / cache transitions (processing -> completed / failed)
  const previousStatus = useRef<{
    projectId: number | null;
    status: JobStatus | null;
  }>({
    projectId: null,
    status: null,
  });

  useEffect(() => {
    const previous = previousStatus.current;
    const currentStatus = jobStatus?.status ?? null;

    if (previous.projectId !== projectId) {
      previousStatus.current = { projectId, status: currentStatus };
      return;
    }

    if (previous.status === 'processing' && currentStatus === 'completed') {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.extractedTasks,
      });

      showToast(
        jobStatus?.message || 'Task extraction completed.',
        'success',
      );
    }

    if (previous.status === 'processing' && currentStatus === 'failed') {
      showToast(
        jobStatus?.message || 'Task extraction failed. Please try again later.',
        'warn',
      );
    }

    previousStatus.current = { projectId, status: currentStatus };
  }, [
    jobStatus?.status,
    jobStatus?.message,
    projectId,
    queryClient,
    showToast,
  ]);

  const extractMutation = useMutation({
    mutationFn: (id: number) => extractTaskRequest(userId, id),
    onSuccess: (response, id) => {
      if (id !== projectId) return;

      queryClient.setQueryData<ExtractionStatusResponse>(
        queryKeys.extractionStatus(id),
        (previous) => ({
          project_id: id,
          status: response.status,
          message: response.message ?? previous?.message ?? null,
        }),
      );

      // Show immediate feedback if the backend skipped/rejected or returned a message
      if (response.message) {
        showToast(response.message, 'info');
      }
    },
    onError: (error) => {
      console.error('Task extraction failed:', error);
      showToast('Task extraction failed. Please try again later.', 'warn');
    },
  });

  const isExtracting =
    jobStatus?.status === 'processing' || extractMutation.isPending;

  const triggerExtraction = () => {
    if (!enabled || isExtracting) return;

    if (!isManager) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.extractedTasks,
      });
      return;
    }

    extractMutation.mutate(projectId);
  };

  return {
    isManager,
    enabled,
    extractionStatus: jobStatus?.status ?? null,
    isExtracting,
    triggerExtraction,
  };
}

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
        /** The whole list the candidate should end up with; the route replaces, not patches. */
        resources?: string[];
        /** Files to upload with this save; the server appends their stored keys. */
        files?: File[];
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
