import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { Project, SummarySettings } from '@/types';
import {
  AFTER_NEW_MESSAGES,
  SCENARIOS,
  type ScenarioScript,
  type ScenarioState,
} from './summaryScenarios';
import { cooldownMinutesLeft } from './logic';
import { useSummaries } from './useExtraction';
import { useSession } from "@/hooks/useSession";

export interface SummaryScreen {
  /** The project whose chat is summarized, or null when nothing has been synced yet. */
  project: Project | null;
  isAll: boolean;
  activeScript: ScenarioScript;
  summary: ScenarioState;
  hasNew: boolean;
  isSummarizing: boolean;
  quotaExceeded: boolean;
  /** Undefined until loaded. */
  settings: SummarySettings | undefined;
  summarize: () => void;
  selectScript: (script: ScenarioScript) => void;
}

/** State shared by the AI summary card and the Summarize button in the page's top bar. */
export function useSummaryScreen(): SummaryScreen {
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds, projects, isAll } = useProjectScope(clean_user_id || '');
  const { data: summaries = {} } = useSummaries();
  const showToast = useToast();

  const [activeScript, setActiveScript] = useState<ScenarioScript>('up_to_date');
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [summary, setSummary] = useState<ScenarioState>(SCENARIOS.up_to_date);

  const [lastSummarizedAt, setLastSummarizedAt] = useState<number | null>(null);

  const project = projects.find((p) => projectIds.includes(p.id) && summaries[p.id]) ?? null;
  const { data: settings } = useQuery({
    queryKey: queryKeys.summarySettings(project?.id ?? ''),
    queryFn: () => api.extraction.getSummarySettings(project!.id),
    enabled: project !== null,
  });
  const hasNew = summary.newMessagesCount > 0;

  const selectScript = (script: ScenarioScript) => {
    setActiveScript(script);
    setSummary(SCENARIOS[script]);
    setQuotaExceeded(false);
  };

  const summarize = () => {
    if (!hasNew) {
      showToast(
        'Conversation is up to date (no new messages found since latest checkpoint).',
        'info',
      );
      return;
    }

    if (settings && summary.newMessagesCount < settings.minNewMessages) {
      showToast(
        `Only ${summary.newMessagesCount} new messages so far. A summary needs at least ${settings.minNewMessages}.`,
        'info',
      );
      return;
    }

    const waitMinutes = settings
      ? cooldownMinutesLeft(lastSummarizedAt, settings.cooldownMinutes, Date.now())
      : 0;
    if (waitMinutes > 0) {
      showToast(
        `The last summary was less than ${settings!.cooldownMinutes} minutes ago. Try again in ${waitMinutes} ${waitMinutes === 1 ? 'minute' : 'minutes'}.`,
        'info',
      );
      return;
    }

    if (activeScript === 'over_quota') {
      setQuotaExceeded(true);
      showToast(
        `Gemini is over its quota, so the ${summary.newMessagesCount} new messages were not summarized. Try again after the quota resets.`,
        'warn',
      );
      return;
    }

    setIsSummarizing(true);
    setTimeout(() => {
      setIsSummarizing(false);
      setSummary(AFTER_NEW_MESSAGES);
      setLastSummarizedAt(Date.now());
      showToast(
        'Incremental summary generated with Gemini 1.5 Flash (14 new messages merged).',
        'success',
      );
    }, 600);
  };

  return {
    project,
    isAll,
    activeScript,
    summary,
    hasNew,
    isSummarizing,
    quotaExceeded,
    settings,
    summarize,
    selectScript,
  };
}
