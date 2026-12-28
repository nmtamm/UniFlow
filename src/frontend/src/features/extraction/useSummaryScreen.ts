import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  JobStatus,
  Project,
  ProjectId,
  SummaryCheckpointItem,
  SummaryFailure,
  SummaryStatus,
} from '@/types';
import { useAiActivity } from '@/hooks/useAiActivity';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';

import { ApiError, api, mutationKeys, queryKeys } from '@/services/api';

import { formatCheckpoint } from './logic';

function toSummaryFailure(error: unknown): SummaryFailure {
  const message =
    error instanceof Error && error.message ? error.message : 'Failed to trigger summarization.';

  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
      case 422:
        return { kind: 'invalid-request', message };
      case 404:
        return { kind: 'missing-project', message };
      case 408:
      case 504:
        return { kind: 'timeout', message };
      case 409:
      case 423:
        return { kind: 'locked', message };
      case 413:
        return { kind: 'window-too-large', message };
      case 429:
        return { kind: 'throttled', message };
      case 500:
      case 502:
        return { kind: 'generator-failed', message };
      case 503:
        return { kind: 'not-connected', message };
      default:
        return { kind: 'unknown', message };
    }
  }

  return { kind: 'unknown', message };
}

export interface SummaryScreen {
  project: Project | null;
  isAll: boolean;

  markdown: string | null;
  latestTime: string;
  model: string | null;
  hasSummary: boolean;

  isLoading: boolean;
  checkpointsError?: boolean;
  retryCheckpoints?: () => void;

  summaryStatus: SummaryStatus['status'] | null;
  failure: SummaryFailure | null;

  summarize: () => void;

  checkpoints: SummaryCheckpointItem[];
  selectedCheckpointId: number | null;
  selectCheckpoint: (checkpoint: SummaryCheckpointItem) => void;

  searchQuery: string;
  setSearchQuery: (query: string) => void;
}

export function useSummaryScreen(): SummaryScreen {
  const session = useSession();
  const user_id = session?.session?.member.id;

  if (!user_id) {
    throw new Error('User ID is not available in session');
  }

  const { projectIds, projects, activeProject, isAll } = useProjectScope(user_id);

  const showToast = useToast();
  const queryClient = useQueryClient();

  const [selectedCheckpointId, setSelectedCheckpointId] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');

  // Resolve current project.
  const project = activeProject ?? projects.find((p) => projectIds.includes(p.id)) ?? null;

  const projectId = Number(project?.id);

  const enabled = Number.isFinite(projectId) && projectId > 0;

  // --------------------------------------------------
  // 1. Project status shared by the manual request and SSE.
  // --------------------------------------------------

  const activity = useAiActivity(projectId, 'summary');
  const mutationKey = mutationKeys.summarize(user_id, projectId);
  // The originating component may have unmounted before the request settled.
  const requests = useMutationState({
    filters: { mutationKey },
    select: (mutation) => ({ status: mutation.state.status, error: mutation.state.error }),
  });
  const request = requests[requests.length - 1];
  const requestPending = request?.status === 'pending';
  const statusKey = useMemo(() => queryKeys.summaryStatus(projectId), [projectId]);

  const { data: jobStatus } = useQuery<SummaryStatus | null>({
    queryKey: statusKey,

    queryFn: () => queryClient.getQueryData<SummaryStatus>(statusKey) ?? null,

    initialData: () => queryClient.getQueryData<SummaryStatus>(statusKey) ?? null,

    enabled: false,
    staleTime: Infinity,
  });

  // --------------------------------------------------
  // 2. Checkpoints + summary
  // --------------------------------------------------

  const checkpointsKey = useMemo(() => queryKeys.projectCheckpoints(projectId), [projectId]);

  const { data: checkpoints = [], isPending: isCheckpointsPending, isError: checkpointsError, refetch } = useQuery({
    queryKey: checkpointsKey,
    queryFn: () => api.summary.getProjectCheckpoints(user_id, projectId),
    enabled: enabled,
  });

  // --------------------------------------------------
  // 3. Handle status transitions from either source
  // --------------------------------------------------

  const previousStatus = useRef<{
    projectId: number | null;
    status: JobStatus | null;
  }>({
    projectId: null,
    status: null,
  });

  useEffect(() => {
    const previous = previousStatus.current;
    const currentStatus = requestPending && (!jobStatus || jobStatus.status === 'idle')
      ? 'processing'
      : jobStatus?.status ?? null;

    if (previous.projectId !== projectId) {
      previousStatus.current = {
        projectId,
        status: currentStatus,
      };
      return;
    }

    if (previous.status === 'processing' && currentStatus === 'completed') {
      void queryClient
        .invalidateQueries({
          queryKey: checkpointsKey,
          exact: true,
        })
        .then(() => {
          const refreshedCheckpoints =
            queryClient.getQueryData<SummaryCheckpointItem[]>(checkpointsKey) ?? [];

          const latest =
            refreshedCheckpoints.find((item) => item.isLatest) ??
            refreshedCheckpoints[refreshedCheckpoints.length - 1] ??
            null;

          setSelectedCheckpointId(latest?.id ?? null);
        });

      showToast(jobStatus?.message || 'Summary updated successfully.', 'success');
    }

    if (previous.status === 'processing' && currentStatus === 'failed') {
      showToast(jobStatus?.message || 'AI Summarization failed.', 'warn');
    }

    previousStatus.current = {
      projectId,
      status: currentStatus,
    };
  }, [requestPending, jobStatus?.status, jobStatus?.message, projectId, checkpointsKey, queryClient, showToast]);

  // --------------------------------------------------
  // 4. Automatically select latest checkpoint
  // --------------------------------------------------

  useEffect(() => {
    if (checkpoints.length === 0) {
      setSelectedCheckpointId(null);
      return;
    }

    const exists = checkpoints.some((checkpoint) => checkpoint.id === selectedCheckpointId);

    if (!exists) {
      const latest =
        checkpoints.find((checkpoint) => checkpoint.isLatest) ??
        checkpoints[checkpoints.length - 1];

      if (latest) {
        setSelectedCheckpointId(latest.id);
      }
    }
  }, [checkpoints, selectedCheckpointId]);

  // --------------------------------------------------
  // 5. Summarize mutation
  // --------------------------------------------------

  const summarizeMutation = useMutation({
    mutationKey,
    mutationFn: (id: ProjectId) => api.summary.triggerSummarize(user_id, id),

    onMutate: (id) => {
      // Fast responses can be batched into the same render as the start.
      previousStatus.current = { projectId: id, status: 'processing' };
      // The POST may stay open for the entire generation, before any SSE arrives.
      queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(id), {
        projectId: id,
        status: 'processing',
        reason: null,
        latestCheckpointId: null,
        message: null,
        updatedAt: null,
      });
    },

    onSuccess: (response, id) => {
      const key = queryKeys.summaryStatus(id);
      const current = queryClient.getQueryData<SummaryStatus>(key);
      // A terminal SSE event may already have finished this request.
      if (current?.status === 'completed' || current?.status === 'failed') return;
      const { status, message } = response;
      if (status === 'completed' || status === 'failed' || status === 'processing') {
        queryClient.setQueryData<SummaryStatus>(key, {
          projectId: id,
          reason: null,
          latestCheckpointId: null,
          updatedAt: null,
          ...current,
          status,
          message: message ?? null,
        });
        if (status === 'completed') {
          // The active screen refreshes and selects the newest checkpoint in its effect.
          void queryClient.invalidateQueries({
            queryKey: queryKeys.projectCheckpoints(id),
            type: 'inactive',
          });
        }
        if (status !== 'processing') return;
      } else {
        // A skipped request must also clear intermediate processing events.
        queryClient.setQueryData(key, null);
      }
      if (id !== lastProjectId.current) return;

      showToast(
        response.message || 'Summarization request accepted. The summary will be updated shortly.',
        status === 'processing' ? 'info' : 'warn',
      );
    },

    onError: (_error, id) => {
      const key = queryKeys.summaryStatus(id);
      const current = queryClient.getQueryData<SummaryStatus>(key);
      if (current?.status === 'completed' || current?.status === 'failed') return;
      queryClient.setQueryData(key, null);
    },
  });

  // --------------------------------------------------
  // 6. Reset local state when project changes
  // --------------------------------------------------

  const lastProjectId = useRef(projectId);

  useEffect(() => {
    if (lastProjectId.current !== projectId) {
      lastProjectId.current = projectId;

      setSelectedCheckpointId(null);
      setSearchQuery('');
    }
  }, [projectId]);

  // --------------------------------------------------
  // 7. Actions
  // --------------------------------------------------

  const busy = activity.checking || activity.job || requestPending;
  const summarize = () => {
    if (!enabled || busy || queryClient.isMutating({ mutationKey }) || jobStatus?.status === 'processing') {
      return;
    }

    summarizeMutation.mutate(projectId as ProjectId);
  };

  const selectCheckpoint = (checkpoint: SummaryCheckpointItem) => {
    setSelectedCheckpointId(checkpoint.id);
  };

  // --------------------------------------------------
  // 8. Display data
  // --------------------------------------------------

  const latestCheckpoint =
    checkpoints.find((checkpoint) => checkpoint.isLatest) ??
    checkpoints[checkpoints.length - 1] ??
    null;

  const selectedCheckpoint =
    checkpoints.find((checkpoint) => checkpoint.id === selectedCheckpointId) ?? latestCheckpoint;

  const markdown = selectedCheckpoint?.summary ?? null;
  const model = null;
  const hasSummary = Boolean(markdown);

  const latestTime = selectedCheckpoint ? formatCheckpoint(selectedCheckpoint.checkpoint) : '';

  return {
    project,
    isAll,

    markdown,
    latestTime,
    model: model,
    hasSummary: hasSummary,

    isLoading: enabled && isCheckpointsPending,
    checkpointsError: enabled && checkpointsError,
    retryCheckpoints: () => { void refetch(); },

    summaryStatus: busy ? 'processing' : jobStatus?.status ?? null,
    failure: !jobStatus && request?.status === 'error' ? toSummaryFailure(request.error) : null,

    summarize,

    checkpoints,
    selectedCheckpointId,
    selectCheckpoint,

    searchQuery,
    setSearchQuery,
  };
}
