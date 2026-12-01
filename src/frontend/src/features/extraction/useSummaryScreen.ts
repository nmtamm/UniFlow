import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import { summaryApiEnabled, summaryFailure } from '@/services/api/summary';
import { setSummaryScript } from '@/services/api/summary.mock';
import type {
  Project,
  ProjectId,
  SummaryCheckpointItem,
  SummaryFailure,
  SummaryProjectSettings,
  SummaryReason,
  SummarySettings,
} from '@/types';
import { formatCheckpoint } from './logic';
import type { ScenarioScript } from './summaryScenarios';

export interface SummaryScreen {
  /** The project whose chat is summarized, or null when no project is in scope. */
  project: Project | null;
  isAll: boolean;
  /** True against the real backend, false while the contract mock serves the screen. */
  isLive: boolean;

  /** Raw Markdown returned by the backend, or null before the first summary exists. */
  markdown: string | null;
  /** Checkpoint, already formatted for display. Empty before the first summary. */
  latestTime: string;
  model: string | null;
  newMessagesCount: number;
  hasNew: boolean;
  /** False before the first summary exists for this project. */
  hasSummary: boolean;

  isLoading: boolean;
  isSummarizing: boolean;
  /** Why the last response looked the way it did. */
  reason: SummaryReason | null;
  /** Null when the last request succeeded. The previous summary stays visible regardless. */
  failure: SummaryFailure | null;
  /** Seconds left on a 429 cooldown, counting down. 0 when summarizing is allowed. */
  retrySeconds: number;

  settings: SummarySettings | undefined;
  projectSettings?: SummaryProjectSettings;
  summarize: () => void;

  /** Historical checkpoints for carousel navigation. */
  checkpoints: SummaryCheckpointItem[];
  selectedCheckpointId: number | null;
  selectCheckpoint: (checkpoint: SummaryCheckpointItem) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  isCheckpointsLoading: boolean;

  /** Demo switcher, only meaningful while the mock is serving. */
  activeScript: ScenarioScript;
  selectScript: (script: ScenarioScript) => void;
}

/** Counts a Retry-After delay down to zero so the card can show a live timer. */
function useCountdown(startSeconds: number | undefined): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!startSeconds) {
      setLeft(0);
      return;
    }
    setLeft(startSeconds);
    const timer = setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          clearInterval(timer);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [startSeconds]);
  return left;
}

export function useSummaryProjectSettings(projectId: ProjectId) {
  const enabled = Number.isFinite(projectId) && projectId > 0;
  const current = useQuery({
    queryKey: queryKeys.summarySettings(projectId),
    queryFn: () => api.summary.getSummarySettings(projectId),
    enabled,
  });

  const legacy = useQuery({
    queryKey: ['extraction', 'legacy-summary-settings', projectId],
    queryFn: () => api.extraction.getSummarySettings(projectId),
    enabled,
  });

  const projectSettings = current.data;
  const settings: SummarySettings | undefined = projectSettings
    ? {
        cooldownMinutes: projectSettings.minTimeMinutes,
        minNewMessages: projectSettings.minMessages,
      }
    : legacy.data;

  return {
    projectSettings,
    settings,
    isLoading: current.isLoading || (!projectSettings && legacy.isLoading),
  };
}

/** State shared by the AI summary card and the Summarize button in the page's top bar. */
export function useSummaryScreen(): SummaryScreen {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const isLive = summaryApiEnabled();
  const { projectIds, projects, activeProject, isAll } = useProjectScope(user_id);
  const showToast = useToast();
  const queryClient = useQueryClient();

  const [activeScript, setActiveScript] = useState<ScenarioScript>('up_to_date');
  const [failure, setFailure] = useState<SummaryFailure | null>(null);
  const [selectedCheckpointId, setSelectedCheckpointId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // One summary belongs to one project, so "All projects" still reads the first project in scope.
  const project = activeProject ?? projects.find((p) => projectIds.includes(p.id)) ?? null;
  const projectId = Number(project?.id);
  const enabled = Number.isFinite(projectId) && projectId > 0;

  const { projectSettings, settings } = useSummaryProjectSettings(projectId);

  const [isPollingJob, setIsPollingJob] = useState(false);
  const statusKey = queryKeys.summaryStatus(projectId);
  const { data: jobStatus } = useQuery({
    queryKey: statusKey,
    queryFn: () => api.summary.getSummaryStatus(projectId),
    enabled: enabled && isPollingJob,
    refetchInterval: isPollingJob ? 1500 : false,
  });

  const summaryKey = queryKeys.projectSummary(projectId);
  const { data: summary, isPending } = useQuery({
    queryKey: summaryKey,
    queryFn: () => api.summary.getProjectSummary(projectId),
    enabled,
    staleTime: 60_000,
    retry: false,
  });

  const checkpointsKey = queryKeys.projectCheckpoints(projectId);
  const { data: checkpoints = [], isPending: isCheckpointsLoading } = useQuery({
    queryKey: checkpointsKey,
    queryFn: () => api.summary.getProjectCheckpoints(projectId),
    enabled,
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (!isPollingJob || !jobStatus) return;
    if (jobStatus.status === 'completed') {
      setIsPollingJob(false);
      queryClient.invalidateQueries({ queryKey: checkpointsKey });
      queryClient.invalidateQueries({ queryKey: summaryKey });
      setSelectedCheckpointId(null);
      showToast(jobStatus.message || 'Summary updated successfully.', 'success');
    } else if (jobStatus.status === 'failed') {
      setIsPollingJob(false);
      showToast(jobStatus.message || 'AI Summarization failed.', 'warn');
    }
  }, [isPollingJob, jobStatus, checkpointsKey, summaryKey, queryClient, showToast]);


  // Keep selectedCheckpointId pointing to the latest checkpoint when not explicitly chosen
  useEffect(() => {
    if (checkpoints.length === 0) {
      setSelectedCheckpointId(null);
      return;
    }
    const exists = checkpoints.some((c) => c.id === selectedCheckpointId);
    if (!exists) {
      const latest = checkpoints.find((c) => c.isLatest) ?? checkpoints[checkpoints.length - 1];
      if (latest) {
        setSelectedCheckpointId(latest.id);
      }
    }
  }, [checkpoints, selectedCheckpointId]);

  const summarizeMutation = useMutation({
    mutationFn: () => api.summary.triggerSummarize(projectId),
    onSuccess: () => {
      setFailure(null);
      setIsPollingJob(true);
      showToast('AI is summarizing conversation in background...', 'info');
    },
    onError: (error) => {
      const next = summaryFailure(error);
      setFailure(next);
      showToast(next.message, 'warn');
    },
  });

  const retrySeconds = useCountdown(
    failure?.kind === 'throttled' ? failure.retryAfterSeconds : undefined,
  );

  // Auto-trigger POST /summarize periodically when autoSummaryEnabled is turned on
  const autoTriggerState = useRef({
    isPending: false,
    isPolling: false,
    retrySeconds: 0,
    mutate: summarizeMutation.mutate,
  });
  autoTriggerState.current = {
    isPending: summarizeMutation.isPending,
    isPolling: isPollingJob,
    retrySeconds,
    mutate: summarizeMutation.mutate,
  };

  useEffect(() => {
    if (!enabled || !projectSettings?.autoSummaryEnabled) return;
    const intervalMs = Math.max(
      30_000,
      (projectSettings.minTimeMinutes > 0 ? projectSettings.minTimeMinutes : 1) * 60_000,
    );
    const interval = setInterval(() => {
      const state = autoTriggerState.current;
      if (!state.isPending && !state.isPolling && state.retrySeconds <= 0) {
        state.mutate();
      }
      queryClient.invalidateQueries({ queryKey: checkpointsKey });
      queryClient.invalidateQueries({ queryKey: summaryKey });
    }, intervalMs);
    return () => clearInterval(interval);
  }, [
    enabled,
    projectSettings?.autoSummaryEnabled,
    projectSettings?.minTimeMinutes,
    checkpointsKey,
    summaryKey,
    queryClient,
  ]);

  // Clear a stale failure when the project changes, so one project's error is never shown against
  // another project's summary.
  const lastProjectId = useRef(projectId);
  useEffect(() => {
    if (lastProjectId.current !== projectId) {
      lastProjectId.current = projectId;
      setFailure(null);
      setSelectedCheckpointId(null);
      setSearchQuery('');
    }
  }, [projectId]);

  const selectScript = (script: ScenarioScript) => {
    setActiveScript(script);
    setFailure(null);
    if (isLive || !enabled) return;
    setSummaryScript(projectId, script);
    queryClient.invalidateQueries({ queryKey: summaryKey });
    queryClient.invalidateQueries({ queryKey: checkpointsKey });
    setSelectedCheckpointId(null);
  };

  const summarize = () => {
    if (summarizeMutation.isPending || retrySeconds > 0) return;
    summarizeMutation.mutate();
  };

  const selectCheckpoint = (checkpoint: SummaryCheckpointItem) => {
    setSelectedCheckpointId(checkpoint.id);
  };

  const selectedCheckpoint = checkpoints.find((c) => c.id === selectedCheckpointId) ?? null;
  const markdown = selectedCheckpoint?.summary ?? summary?.markdown ?? null;
  const latestTime = selectedCheckpoint
    ? formatCheckpoint(selectedCheckpoint.checkpoint)
    : formatCheckpoint(summary?.latestSummarizationTime);

  return {
    project,
    isAll,
    isLive,
    markdown,
    latestTime,
    model: summary?.model ?? null,
    newMessagesCount: summary?.newMessagesCount ?? 0,
    hasNew: (summary?.newMessagesCount ?? 0) > 0,
    hasSummary: Boolean(markdown?.trim()),
    isLoading: enabled && (isPending || (checkpoints.length === 0 && isCheckpointsLoading)),
    isSummarizing: summarizeMutation.isPending || isPollingJob,
    reason: summary?.reason ?? null,
    failure,
    retrySeconds,
    settings,
    projectSettings,
    summarize,
    checkpoints,
    selectedCheckpointId,
    selectCheckpoint,
    searchQuery,
    setSearchQuery,
    isCheckpointsLoading,
    activeScript,
    selectScript,
  };
}
