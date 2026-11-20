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
