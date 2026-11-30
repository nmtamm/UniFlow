import axios from 'axios';
import type {
  ProjectSummary,
  SummaryCheckpointItem,
  SummaryDepth,
  SummaryFailure,
  SummaryFailureKind,
  SummaryProjectSettings,
  SummaryStatus,
} from '@/types';

import { apiRoot as API_URL, sessionConfig } from './client';
import {
  toProjectSummary,
  toSummaryCheckpointItem,
  toSummaryProjectSettings,
  toSummaryStatus,
  type SummarizeInput,
  type SummaryCheckpointResponse,
  type SummaryResponse,
  type SummarySettingsResponse,
  type SummaryStatusResponse,
} from './dto/summary.dto';
import {
  mockGetCheckpoints,
  mockGetSummary,
  mockGetSummarySettings,
  mockGetSummaryStatus,
  mockSummarize,
  mockTriggerSummarize,
  mockUpdateSummarySettings,
} from './summary.mock';

export type * from './dto/summary.dto';

/**
 * Enable only on a backend that implements docs/api-contract/summary-api-contract.md.
 * While this is off the AI summary screen runs on its demo scenarios.
 */
export function summaryApiEnabled(): boolean {
  return import.meta.env.VITE_SUMMARY_API === 'true';
}

/** Reads the stored summary. Never fetches messages and never calls the model. */
export async function getProjectSummary(projectId: number): Promise<ProjectSummary> {
  // if (!summaryApiEnabled()) return toProjectSummary(await mockGetSummary(projectId));
  const { data } = await axios.get<SummaryResponse>(
    `${API_URL}/projects/${projectId}/summary`,
    sessionConfig(),
  );
  return toProjectSummary(data);
}

/**
 * Reads all checkpoints in chronological order (Oldest -> Newest).
 * When live API is enabled, calls `GET /api/projects/{projectId}/summary/checkpoints`.
 * If the endpoint returns 404, gracefully falls back to the single stored summary.
 */
export async function getProjectCheckpoints(
  projectId: number,
): Promise<SummaryCheckpointItem[]> {
  // if (!summaryApiEnabled()) return mockGetCheckpoints(projectId);
  try {
    const { data } = await axios.get<SummaryCheckpointResponse[]>(
      `${API_URL}/projects/${projectId}/summary/checkpoints`,
      sessionConfig(),
    );
    if (Array.isArray(data) && data.length > 0) {
      return data.map(toSummaryCheckpointItem);
    }
  } catch (err) {
    if (!axios.isAxiosError(err) || err.response?.status !== 404) {
      throw err;
    }
  }
  const latest = await getProjectSummary(projectId);
  if (!latest.markdown) return [];
  return [
    {
      id: 1,
      projectId,
      checkpoint: latest.latestSummarizationTime ?? new Date().toISOString(),
      summary: latest.markdown,
      isLatest: true,
    },
  ];
}

/**
 * Merges new messages into the stored summary.
 * The server owns the cooldown and the minimum-message threshold, so a refused request comes back
 * as `429` or as a `reason` of `up_to_date` / `insufficient_messages` rather than being blocked here.
 */
export async function summarizeProject(
  projectId: number,
  depth?: SummaryDepth,
): Promise<ProjectSummary> {
  // if (!summaryApiEnabled()) return toProjectSummary(await mockSummarize(projectId));
  // The endpoint accepts no body at all, so only send one when a depth was chosen.
  const body: SummarizeInput | undefined = depth ? { depth } : undefined;
  const { data } = await axios.post<SummaryResponse>(
    `${API_URL}/projects/${projectId}/summarize`,
    body,
    sessionConfig(),
  );
  return toProjectSummary(data);
}

/**
 * Triggers background asynchronous summarization without waiting for LLM completion.
 * Returns HTTP 202 Accepted.
 */
export async function triggerSummarize(
  projectId: number,
  depth?: SummaryDepth,
): Promise<{ status: string; projectId: number }> {
  // if (!summaryApiEnabled()) {
  //   const res = await mockTriggerSummarize(projectId);
  //   return { status: res.status, projectId: res.project_id };
  // }
  const body: SummarizeInput | undefined = depth ? { depth } : undefined;
  const { data } = await axios.post<{ status: string; project_id: number }>(
    `${API_URL}/projects/${projectId}/summarize?async_mode=true`,
    body,
    sessionConfig(),
  );
  return { status: data.status, projectId: data.project_id };
}

/**
 * Checks the status of the background summarization job.
 */
export async function getSummaryStatus(projectId: number): Promise<SummaryStatus> {
  // if (!summaryApiEnabled()) return toSummaryStatus(await mockGetSummaryStatus(projectId));
  const { data } = await axios.get<SummaryStatusResponse>(
    `${API_URL}/projects/${projectId}/summary/status`,
    sessionConfig(),
  );
  return toSummaryStatus(data);
}

/**
 * Gets project AI summary configuration (Auto-summary switch, min interval, min messages).
 */
export async function getSummarySettings(projectId: number): Promise<SummaryProjectSettings> {
  // if (!summaryApiEnabled()) return toSummaryProjectSettings(await mockGetSummarySettings(projectId));
  const { data } = await axios.get<SummarySettingsResponse>(
    `${API_URL}/projects/${projectId}/summary/settings`,
    sessionConfig(),
  );
  return toSummaryProjectSettings(data);
}

/**
 * Updates project AI summary configuration.
 */
export async function updateSummarySettings(
  projectId: number,
  settings: Partial<SummaryProjectSettings>,
): Promise<SummaryProjectSettings> {
  // if (!summaryApiEnabled()) {
  //   return toSummaryProjectSettings(await mockUpdateSummarySettings(projectId, settings));
  // }
  const payload = {
    project_id: projectId,
    auto_summary_enabled: Boolean(settings.autoSummaryEnabled),
    min_time_minutes: settings.minTimeMinutes ?? 30,
    min_messages: settings.minMessages ?? 10,
  };
  const { data } = await axios.put<SummarySettingsResponse>(
    `${API_URL}/projects/${projectId}/summary/settings`,
    payload,
    sessionConfig(),
  );
  return toSummaryProjectSettings(data);
}

const FAILURE_BY_STATUS: Record<number, { kind: SummaryFailureKind; message: string }> = {
  404: { kind: 'missing-project', message: 'This project no longer exists.' },
  409: {
    kind: 'locked',
    message: 'Another summary is already running for this project. Try again in a moment.',
  },
  413: {
    kind: 'window-too-large',
    message:
      'Too many new messages to summarize in one request. The checkpoint was left unchanged, so ask the team to run this more often.',
  },
  422: { kind: 'invalid-request', message: 'The summary request was rejected as invalid.' },
  429: {
    kind: 'throttled',
    message: 'Summaries are rate limited right now.',
  },
  502: {
    kind: 'generator-failed',
    message: 'The AI provider could not produce a summary. The saved summary is unchanged.',
  },
  503: {
    kind: 'not-connected',
    message: 'AI summarization is not connected on the server yet.',
  },
  504: {
    kind: 'timeout',
    message: 'The AI provider timed out. The saved summary is unchanged.',
  },
};

/**
 * Seconds to wait, taken from the `Retry-After` response header.
 * Returns undefined when the header is absent or not a usable number of seconds.
 */
function retryAfterSeconds(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const raw = (headers as Record<string, unknown>)['retry-after'];
  if (raw === undefined || raw === null) return undefined;
  const seconds = Number(typeof raw === 'string' ? raw.trim() : raw);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined;
}

/** The server's own sentence when it sent a usable one. 422 sends an array, which we ignore. */
function serverDetail(error: unknown): string | undefined {
  if (!axios.isAxiosError<{ detail?: unknown }>(error)) return undefined;
  const detail = error.response?.data?.detail;
  return typeof detail === 'string' && detail.trim() ? detail.trim() : undefined;
}

/** Maps any thrown value onto a failure the summary screen can render. */
export function summaryFailure(error: unknown): SummaryFailure {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  const known = status === undefined ? undefined : FAILURE_BY_STATUS[status];

  if (!known) {
    return {
      kind: 'unknown',
      message:
        serverDetail(error) ||
        (error instanceof Error && error.message) ||
        'The summary could not be loaded.',
    };
  }

  const failure: SummaryFailure = {
    kind: known.kind,
    // A 429 can mean either cooldown or provider quota, and only the server knows which.
    message: serverDetail(error) || known.message,
  };
  if (known.kind === 'throttled') {
    const seconds = axios.isAxiosError(error)
      ? retryAfterSeconds(error.response?.headers)
      : undefined;
    if (seconds !== undefined) failure.retryAfterSeconds = seconds;
  }
  return failure;
}
