import type { ProjectSummary, SummaryDepth, SummaryReason } from '@/types';

/**
 * Direct payload received from the backend for a project summary.
 * Both `GET /api/projects/{id}/summary` and `POST /api/projects/{id}/summarize` return this shape.
 * See docs/api-contract/summary-api-contract.md.
 */
export interface SummaryResponse {
  project_id: number;
  /** Markdown. Null before the first summary. */
  summary: string | null;
  // is_new: boolean;
  /** UTC. Null before the first summary. */
  // latest_summarization_time: string | null;
  // new_messages_count: number;
  /** Describes the current generation only; null when nothing was generated. */
  model: string | null;
  /** Describes the current generation only; 0 when nothing was generated. */
  // tokens_used: number;
  reason: SummaryReason;
}

/** Optional body for the summarize endpoint. The endpoint also accepts no body at all. */
export interface SummarizeInput {
  depth?: SummaryDepth;
}

export function toProjectSummary(response: SummaryResponse): ProjectSummary {
  return {
    projectId: response.project_id,
    markdown: response.summary ?? null,
    // isNew: response.is_new === true,
    // latestSummarizationTime: response.latest_summarization_time ?? null,
    // newMessagesCount: response.new_messages_count ?? 0,
    model: response.model ?? null,
    // tokensUsed: response.tokens_used ?? 0,
    reason: response.reason,
  };
}

export interface SummaryCheckpointResponse {
  id: number;
  project_id: number;
  checkpoint: string;
  summary: string;
  is_latest?: boolean;
}

export function toSummaryCheckpointItem(res: SummaryCheckpointResponse): import('@/types').SummaryCheckpointItem {
  return {
    id: res.id,
    projectId: res.project_id,
    checkpoint: res.checkpoint,
    summary: res.summary,
    isLatest: Boolean(res.is_latest),
  };
}

export interface SummaryStatusResponse {
  project_id: number;
  status: 'idle' | 'processing' | 'completed' | 'failed';
  reason?: string | null;
  latest_checkpoint_id?: number | null;
  message?: string | null;
  updated_at?: string | null;
}

export function toSummaryStatus(res: SummaryStatusResponse): import('@/types').SummaryStatus {
  return {
    projectId: res.project_id,
    status: res.status,
    reason: res.reason ?? null,
    latestCheckpointId: res.latest_checkpoint_id ?? null,
    message: res.message ?? null,
    updatedAt: res.updated_at ?? null,
  };
}

export interface SummarySettingsResponse {
  project_id: number;
  auto_summary_enabled: boolean;
  min_time_minutes: number;
  min_messages: number;
}

export function toSummaryProjectSettings(res: SummarySettingsResponse): import('@/types').SummaryProjectSettings {
  return {
    projectId: res.project_id,
    autoSummaryEnabled: Boolean(res.auto_summary_enabled),
    minTimeMinutes: res.min_time_minutes,
    minMessages: res.min_messages,
  };
}

