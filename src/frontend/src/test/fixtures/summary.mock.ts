// Stands in for the summary backend until the AI integration is connected.
// It answers the exact shape of docs/api-contract/summary-api-contract.md, including its error
// statuses, so the screen exercises the real client and no UI changes when the flag flips.
import { AxiosError, AxiosHeaders } from 'axios';
import { respond } from '@/services/api/client';
import type {
  SummaryResponse,
  SummarySettingsResponse,
  SummaryStatusResponse,
} from '@/services/api/dto/summary.dto';
import type { SummaryCheckpointItem, SummaryProjectSettings } from '@/types';

interface MockSummaryResponse extends SummaryResponse {
  is_new: boolean;
  latest_summarization_time: string;
  new_messages_count: number;
  tokens_used: number;
}
import {
  AFTER_NEW_MESSAGES,
  SCENARIOS,
  type ScenarioScript,
  type ScenarioState,
} from '@/test/fixtures/summaryScenarios';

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

interface MockHistoricalCheckpoint {
  id: number;
  checkpoint: string;
  summary: string;
}

interface MockJobState {
  status: 'idle' | 'processing' | 'completed' | 'failed';
  reason: string | null;
  message: string | null;
  latestCheckpointId: number | null;
  updatedAt: string;
}

interface MockSettingsState {
  autoSummaryEnabled: boolean;
  minTimeMinutes: number;
  minMessages: number;
}

interface MockProjectState {
  script: ScenarioScript;
  markdown: string;
  latestIso: string;
  pastCheckpoints: MockHistoricalCheckpoint[];
  job: MockJobState;
  settings: MockSettingsState;
}

const INITIAL_CHECKPOINT = '2026-10-21T14:30:00.000Z';

function createDefaultPastCheckpoints(): MockHistoricalCheckpoint[] {
  return [
    {
      id: 101,
      checkpoint: '2026-10-07T09:15:00.000Z',
      summary: [
        '## Overview',
        'Project kickoff and technology stack alignment.',
        '',
        '## What the team agreed',
        '- **Tech Stack:** React + Vite frontend, FastAPI backend, SQL Server database.',
        '- **Sprint Cadence:** 2-week iteration cycles with weekly client check-ins.',
        '',
        '## Still open',
        '- Choose between Discord bot and Telegram bot integration.',
      ].join('\n'),
    },
    {
      id: 102,
      checkpoint: '2026-10-14T11:30:00.000Z',
      summary: [
        '## Overview',
        'Database schema v1 and initial authentication wireframes.',
        '',
        '## What the team agreed',
        '- **Database Schema:** Finalized User, Project, Task, and Role tables.',
        '- **Security:** JWT authentication with HMAC-SHA256 tokens.',
        '- **Bot Gateway:** Multi-platform bot architecture supporting Discord and Telegram.',
      ].join('\n'),
    },
    {
      id: 103,
      checkpoint: '2026-10-21T14:30:00.000Z',
      summary: scenarioToMarkdown(SCENARIOS.up_to_date),
    },
  ];
}

function initialState(): MockProjectState {
  return {
    script: 'up_to_date',
    markdown: scenarioToMarkdown(SCENARIOS.up_to_date),
    latestIso: INITIAL_CHECKPOINT,
    pastCheckpoints: createDefaultPastCheckpoints(),
    job: {
      status: 'idle',
      reason: null,
      message: null,
      latestCheckpointId: null,
      updatedAt: new Date().toISOString(),
    },
    settings: {
      autoSummaryEnabled: false,
      minTimeMinutes: 30,
      minMessages: 10,
    },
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
  // Sync the latest checkpoint in pastCheckpoints as well
  if (state.pastCheckpoints.length > 0) {
    state.pastCheckpoints[state.pastCheckpoints.length - 1].summary = state.markdown;
    state.pastCheckpoints[state.pastCheckpoints.length - 1].checkpoint = INITIAL_CHECKPOINT;
  }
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

function base(projectId: number, state: MockProjectState): MockSummaryResponse {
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
export function mockGetSummary(projectId: number): Promise<MockSummaryResponse> {
  return respond(base(projectId, stateFor(projectId)), 120);
}

/** Returns the list of all historical checkpoints (Oldest -> Newest). */
export function mockGetCheckpoints(projectId: number): Promise<SummaryCheckpointItem[]> {
  const state = stateFor(projectId);
  const items: SummaryCheckpointItem[] = state.pastCheckpoints.map((cp, idx) => ({
    id: cp.id,
    projectId,
    checkpoint: cp.checkpoint,
    summary: cp.summary,
    isLatest: idx === state.pastCheckpoints.length - 1,
  }));
  return respond(items, 150);
}

export function mockGetSummaryStatus(projectId: number): Promise<SummaryStatusResponse> {
  const state = stateFor(projectId);
  return respond(
    {
      project_id: projectId,
      status: state.job.status,
      reason: state.job.reason,
      latest_checkpoint_id: state.job.latestCheckpointId,
      message: state.job.message,
      updated_at: state.job.updatedAt,
    },
    80,
  );
}

export function mockTriggerSummarize(
  projectId: number,
): Promise<{ status: 'processing'; project_id: number; message: string }> {
  const state = stateFor(projectId);
  state.job = {
    status: 'processing',
    reason: null,
    message: 'AI is summarizing conversations in background...',
    latestCheckpointId: null,
    updatedAt: new Date().toISOString(),
  };

  // Simulate background job completion after 1.5 seconds
  setTimeout(() => {
    if (state.script === 'over_quota') {
      state.job = {
        status: 'failed',
        reason: 'error',
        message: 'Gemini is over quota.',
        latestCheckpointId: null,
        updatedAt: new Date().toISOString(),
      };
      return;
    }
    if (state.script === 'few_messages') {
      state.job = {
        status: 'completed',
        reason: 'insufficient_messages',
        message: 'Only 3 new messages, below threshold.',
        latestCheckpointId: null,
        updatedAt: new Date().toISOString(),
      };
      return;
    }
    if (state.script === 'up_to_date') {
      state.job = {
        status: 'completed',
        reason: 'up_to_date',
        message: 'Conversation is up to date.',
        latestCheckpointId: null,
        updatedAt: new Date().toISOString(),
      };
      return;
    }

    // Default or new_gemini
    const newText = scenarioToMarkdown(AFTER_NEW_MESSAGES);
    const newIso = new Date().toISOString();
    state.markdown = newText;
    state.latestIso = newIso;
    const nextId = (state.pastCheckpoints[state.pastCheckpoints.length - 1]?.id ?? 100) + 1;
    state.pastCheckpoints.push({
      id: nextId,
      checkpoint: newIso,
      summary: newText,
    });
    state.job = {
      status: 'completed',
      reason: 'generated',
      message: 'Summary updated with 14 new messages.',
      latestCheckpointId: nextId,
      updatedAt: new Date().toISOString(),
    };
  }, 1500);

  return respond(
    {
      status: 'processing',
      project_id: projectId,
      message: 'Summarization task scheduled in background.',
    },
    100,
  );
}

export function mockGetSummarySettings(projectId: number): Promise<SummarySettingsResponse> {
  const state = stateFor(projectId);
  return respond(
    {
      project_id: projectId,
      auto_summary_enabled: state.settings.autoSummaryEnabled,
      min_time_minutes: state.settings.minTimeMinutes,
      min_messages: state.settings.minMessages,
    },
    80,
  );
}

export function mockUpdateSummarySettings(
  projectId: number,
  settings: Partial<SummaryProjectSettings>,
): Promise<SummarySettingsResponse> {
  const state = stateFor(projectId);
  if (settings.autoSummaryEnabled !== undefined) {
    state.settings.autoSummaryEnabled = settings.autoSummaryEnabled;
  }
  if (settings.minTimeMinutes !== undefined) {
    state.settings.minTimeMinutes = settings.minTimeMinutes;
  }
  if (settings.minMessages !== undefined) {
    state.settings.minMessages = settings.minMessages;
  }
  return respond(
    {
      project_id: projectId,
      auto_summary_enabled: state.settings.autoSummaryEnabled,
      min_time_minutes: state.settings.minTimeMinutes,
      min_messages: state.settings.minMessages,
    },
    100,
  );
}

export function mockSummarize(projectId: number): Promise<MockSummaryResponse> {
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
  const newText = scenarioToMarkdown(AFTER_NEW_MESSAGES);
  const newIso = new Date().toISOString();
  state.markdown = newText;
  state.latestIso = newIso;

  // Append new checkpoint to historical timeline
  const nextId = (state.pastCheckpoints[state.pastCheckpoints.length - 1]?.id ?? 100) + 1;
  state.pastCheckpoints.push({
    id: nextId,
    checkpoint: newIso,
    summary: newText,
  });

  return respond(
    {
      ...base(projectId, state),
      summary: newText,
      latest_summarization_time: newIso,
      is_new: true,
      new_messages_count: 14,
      model: 'Gemini 1.5 Flash',
      tokens_used: 1240,
      reason: 'generated',
    },
    600,
  );
}
