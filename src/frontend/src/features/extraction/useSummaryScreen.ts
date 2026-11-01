import { useState } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import type { Project } from '@/types';
import {
  AFTER_NEW_MESSAGES,
  SCENARIOS,
  type ScenarioScript,
  type ScenarioState,
} from './summaryScenarios';
import { useSummaries } from './useExtraction';

export interface SummaryScreen {
  /** The project whose chat is summarized, or null when nothing has been synced yet. */
  project: Project | null;
  isAll: boolean;
  activeScript: ScenarioScript;
  summary: ScenarioState;
  hasNew: boolean;
  isSummarizing: boolean;
  quotaExceeded: boolean;
  summarize: () => void;
  selectScript: (script: ScenarioScript) => void;
}

/** State shared by the AI summary card and the Summarize button in the page's top bar. */
export function useSummaryScreen(): SummaryScreen {
  const { projectIds, projects, isAll } = useProjectScope();
  const { data: summaries = {} } = useSummaries();
  const showToast = useToast();

  const [activeScript, setActiveScript] = useState<ScenarioScript>('up_to_date');
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [summary, setSummary] = useState<ScenarioState>(SCENARIOS.up_to_date);

  const project = projects.find((p) => projectIds.includes(p.id) && summaries[p.id]) ?? null;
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
    summarize,
    selectScript,
  };
}
