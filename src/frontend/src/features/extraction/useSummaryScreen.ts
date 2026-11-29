import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import { summaryApiEnabled, summaryFailure } from '@/services/api/summary';
import { setSummaryScript } from '@/services/api/summary.mock';
import type { Project, SummaryCheckpointItem, SummaryFailure, SummaryReason, SummarySettings } from '@/types';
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

  const { data: settings } = useQuery({
    queryKey: queryKeys.summarySettings(projectId),
    queryFn: () => api.extraction.getSummarySettings(project!.id),
    enabled: project !== null,
  });

  const summaryKey = queryKeys.projectSummary(projectId);
  const { data: summary, isPending } = useQuery({
    queryKey: summaryKey,
    queryFn: () => api.summary.getProjectSummary(projectId),
    enabled,
    // The stored summary only changes when someone runs a summary, which we write back by hand.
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
    mutationFn: () => api.summary.summarizeProject(projectId),
    onSuccess: (result) => {
      setFailure(null);
      queryClient.setQueryData(summaryKey, result);
      queryClient.invalidateQueries({ queryKey: checkpointsKey });
      setSelectedCheckpointId(null);
      if (result.reason === 'generated') {
        const count = result.newMessagesCount;
        showToast(
          `Summary updated with ${count} new ${count === 1 ? 'message' : 'messages'}.`,
          'success',
        );
      } else if (result.reason === 'insufficient_messages') {
        // UC 2.5 alternative 1: the server kept the previous summary on purpose.
        showToast(
          `Only ${result.newMessagesCount} new messages so far, which is below the server's threshold.`,
          'info',
        );
      } else {
        showToast('Conversation is up to date since the latest checkpoint.', 'info');
      }
    },
    // UC 2.5 alternative 2: surface the failure but keep the stored summary on screen.
    onError: (error) => {
      const next = summaryFailure(error);
      setFailure(next);
      showToast(next.message, 'warn');
    },
  });

  const retrySeconds = useCountdown(
    failure?.kind === 'throttled' ? failure.retryAfterSeconds : undefined,
  );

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
    isSummarizing: summarizeMutation.isPending,
    reason: summary?.reason ?? null,
    failure,
    retrySeconds,
    settings,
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
