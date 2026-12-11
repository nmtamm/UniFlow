export type SummaryModel = 'Gemini 1.5 Flash' | 'Qwen2.5-7B';
export type SummaryScope = 'buffer' | '24h' | 'custom';
export type SummaryDepth = 'concise' | 'detailed' | 'tasks_only';

export interface SummaryRequest {
    scope: SummaryScope;
    model: SummaryModel;
    depth: SummaryDepth;
}

export interface ConversationSummary {
    model: SummaryModel;
    tokensUsed: number;
    /** Text with **bold** markers. */
    text: string;
    bufferedMessages: number;
    channel: string;
    /** Checkpoint timestamp from SQL Server PROJECT table (Scenario 5). */
    latestSummarizationTime?: string;
    /** Key decisions extracted from delta messages (Scenario 5). */
    keyDecisions?: string[];
    /** Unresolved discussions or items under monitoring (Scenario 5). */
    unresolvedIssues?: string[];
    /** Flag indicating whether the summary was newly generated or served from cache. */
    isNew?: boolean;
}

/** Per-project limits on how often the manager-triggered AI summary may run. */
export interface SummarySettings {
    /** Minutes that must pass after a summary before the next one can run. */
    cooldownMinutes: number;
    /** New messages needed since the last summary before the next one can run. */
    minNewMessages: number;
}

/**
 * Why a summary response looks the way it does.
 * Mirrors `reason` in docs/api-contract/summary-api-contract.md.
 */
export type SummaryReason = 'generated' | 'up_to_date' | 'insufficient_messages' | 'cached';

/**
 * A project's stored summary as served by the real backend.
 * Distinct from {@link ConversationSummary}, which backs the demo scenarios.
 */
export interface ProjectSummary {
    /** Integer primary key of [Project], not the demo's project name. */
    projectId: number;
    /** Markdown produced by the model. Null before the first summary exists. */
    markdown: string | null;
    /** True only when this response generated fresh content (`reason: 'generated'`). */
    // isNew: boolean;
    /** UTC ISO timestamp of the checkpoint, or null before the first summary. */
    // latestSummarizationTime: string | null;
    /** Eligible new messages the backend scanned for this request. Always 0 for GET. */
    // newMessagesCount: number;
    /** Describes the current generation only; null when nothing was generated. */
    model: string | null;
    /** Describes the current generation only; 0 when nothing was generated. */
    // tokensUsed: number;
    reason: SummaryReason;
}

/** Why a summary request could not be served. */
export type SummaryFailureKind =
    | 'missing-project'
    | 'locked'
    | 'window-too-large'
    | 'invalid-request'
    | 'throttled'
    | 'generator-failed'
    | 'not-connected'
    | 'timeout'
    | 'unknown';

export interface SummaryFailure {
    kind: SummaryFailureKind;
    /** Sentence ready to show the user. */
    message: string;
    /** Seconds from the `Retry-After` header; only ever set for `throttled`. */
    retryAfterSeconds?: number;
}

/** Checkpoint entry in the project's historical timeline. */
export interface SummaryCheckpointItem {
    id: number;
    projectId: number;
    checkpoint: string;
    summary: string;
    isLatest?: boolean;
}

export type JobStatus = 'idle' | 'processing' | 'completed' | 'failed';

export interface SummaryStatus {
    projectId: number;
    status: JobStatus;
    reason: string | null;
    latestCheckpointId: number | null;
    message: string | null;
    updatedAt: string | null;
}

export interface SummaryProjectSettings {
    projectId: number;
    autoSummaryEnabled: boolean;
    minTimeMinutes: number;
    minMessages: number;
}

