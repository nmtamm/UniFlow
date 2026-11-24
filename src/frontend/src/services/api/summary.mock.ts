// Stands in for the summary backend until the AI integration is connected.
// It answers the exact shape of docs/api-contract/summary-api-contract.md, including its error
// statuses, so the screen exercises the real client and no UI changes when the flag flips.
import { AxiosError, AxiosHeaders } from 'axios';
import { respond } from './client';
import type { SummaryResponse } from './dto/summary.dto';
import {
  AFTER_NEW_MESSAGES,
  SCENARIOS,
  type ScenarioScript,
  type ScenarioState,
} from '@/features/extraction/summaryScenarios';

/** Headings are chosen so the parser classifies them the way the screen expects. */
export function scenarioToMarkdown(state: ScenarioState): string {
  const blocks = [`## Overview\n${state.synthesisTitle}`];
  if (state.keyPoints.length) {
    const points = state.keyPoints.map(({ title, detail }) => `- **${title}:** ${detail}`);
    blocks.push(`## What the team agreed\n${points.join('\n')}`);
  }
  if (state.unresolvedIssues.length) {
    blocks.push(`## Still open\n${state.unresolvedIssues.map((i) => `- ${i}`).join('\n')}`);
  }
  return blocks.join('\n\n');
}

interface MockProjectState {
  script: ScenarioScript;
  markdown: string;
  latestIso: string;
}

const INITIAL_CHECKPOINT = '2026-10-21T14:30:00.000Z';

function initialState(script: ScenarioScript = 'up_to_date'): MockProjectState {
  return {
    script,
    markdown: scenarioToMarkdown(SCENARIOS[script]),
    latestIso: INITIAL_CHECKPOINT,
  };
}

const projects = new Map<number, MockProjectState>();

function stateFor(projectId: number): MockProjectState {
  let state = projects.get(projectId);
  if (!state) {
    state = initialState();
    projects.set(projectId, state);
  }
  return state;
}

/** Lets the demo switcher choose which outcome the next request produces. */
export function setSummaryScript(projectId: number, script: ScenarioScript): void {
  const state = stateFor(projectId);
  state.script = script;
  state.markdown = scenarioToMarkdown(SCENARIOS[script]);
  state.latestIso = INITIAL_CHECKPOINT;
}

export function resetSummaryMock(): void {
  projects.clear();
}

function httpError(status: number, detail: string, headers: Record<string, string> = {}) {
  const error = new AxiosError(detail);
  error.response = {
    status,
    statusText: '',
    data: { detail },
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
  } as never;
  return error;
}

function base(projectId: number, state: MockProjectState): SummaryResponse {
  return {
    project_id: projectId,
    summary: state.markdown,
    is_new: false,
    latest_summarization_time: state.latestIso,
    new_messages_count: 0,
    model: null,
    tokens_used: 0,
    reason: 'cached',
  };
}

/** Reading never calls a model, so it works for every script, including the offline one. */
export function mockGetSummary(projectId: number): Promise<SummaryResponse> {
  return respond(base(projectId, stateFor(projectId)), 120);
}

export function mockSummarize(projectId: number): Promise<SummaryResponse> {
  const state = stateFor(projectId);

  if (state.script === 'over_quota') {
    // The contract folds a provider quota error into 429 alongside the cooldown.
    return Promise.reject(
      httpError(429, 'Gemini is over its quota, so the 14 new messages were not summarized.', {
        'retry-after': '300',
      }),
    );
  }

  if (state.script === 'not_connected') {
    return Promise.reject(
      httpError(503, 'The summary generator has not been connected on the server yet.'),
    );
  }

  if (state.script === 'few_messages') {
    return respond(
      { ...base(projectId, state), new_messages_count: 3, reason: 'insufficient_messages' },
      300,
    );
  }

  if (state.script === 'up_to_date') {
    return respond({ ...base(projectId, state), reason: 'up_to_date' }, 300);
  }

  // new_gemini: merge the delta and move the checkpoint, exactly as `generated` describes.
  state.markdown = scenarioToMarkdown(AFTER_NEW_MESSAGES);
  state.latestIso = new Date().toISOString();
  return respond(
    {
      ...base(projectId, state),
      is_new: true,
      new_messages_count: 14,
      model: 'Gemini 1.5 Flash',
      tokens_used: 1240,
      reason: 'generated',
    },
    600,
  );
}
