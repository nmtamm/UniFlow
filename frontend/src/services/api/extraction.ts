import { db } from '@/services/mock';
import type {
  ConversationSummary,
  DivisionFeedback,
  ExtractedTask,
  ProjectId,
  SummaryRequest,
} from '@/types';
import { fail, respond } from './client';

export function listExtractedTasks(): Promise<ExtractedTask[]> {
  return respond(db.extractedTasks);
}

export function listSummaries(): Promise<Record<ProjectId, ConversationSummary>> {
  return respond(db.summaries);
}

function findTask(id: string): ExtractedTask | undefined {
  return db.extractedTasks.find((t) => t.id === id);
}

export function setExtractedAssignee(
  id: string,
  assigneeId: string | null,
): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.assigneeId = assigneeId;
  return respond(task);
}

export function setExtractedConfirmed(id: string, confirmed: boolean): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.confirmed = confirmed;
  return respond(task);
}

export function confirmAllExtracted(projectIds: ProjectId[]): Promise<number> {
  const pending = db.extractedTasks.filter((t) => projectIds.includes(t.projectId) && !t.confirmed);
  pending.forEach((t) => (t.confirmed = true));
  return respond(pending.length);
}

/** Assigns every extracted task in scope to the member the AI ranked highest. */
export function autoAssignExtracted(projectIds: ProjectId[]): Promise<void> {
  for (const task of db.extractedTasks) {
    if (projectIds.includes(task.projectId)) task.assigneeId = task.recommendedAssigneeId;
  }
  return respond(undefined);
}

export function setMemberReady(id: string, ready: boolean): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.memberReady = ready;
  return respond(task);
}

export interface FetchResult {
  added: number;
  buffered: number;
  channels: string[];
}

/** Raw message sync: no LLM call, so it costs no tokens. */
export function fetchMessages(projectIds: ProjectId[]): Promise<FetchResult> {
  let buffered = 0;
  const channels: string[] = [];
  for (const id of projectIds) {
    const summary = db.summaries[id];
    if (!summary) continue;
    summary.bufferedMessages += 6;
    buffered += summary.bufferedMessages;
    channels.push(summary.channel);
  }
  return respond({ added: 6 * channels.length, buffered, channels }, 450);
}

const SCOPE_TOKENS: Record<SummaryRequest['scope'], number> = {
  buffer: 1240,
  '24h': 2920,
  custom: 1810,
};
const SCOPE_LABEL: Record<SummaryRequest['scope'], string> = {
  buffer: 'Recent buffer',
  '24h': 'Past 24h',
  custom: 'Custom window',
};

/** Runs the LLM summary for one project (consumes tokens). */
export function runSummary(
  projectId: ProjectId,
  request: SummaryRequest,
): Promise<ConversationSummary> {
  const summary = db.summaries[projectId];
  if (!summary) return fail('This project has no synced channel yet.');
  const base = SCOPE_TOKENS[request.scope];
  summary.model = request.model;
  summary.tokensUsed = request.model === 'Qwen2.5-7B' ? Math.round(base * 1.2) : base;
  summary.text = `Analyzed **${SCOPE_LABEL[request.scope]}** via **${request.model}**: extracted tasks for PA0 LaTeX compilation, Qwen2.5-7B benchmark validation, and prototype design audit. All actionable items are updated in the queue.`;
  return respond(summary, 600);
}

export function listFeedback(): Promise<DivisionFeedback[]> {
  return respond(db.divisionFeedback);
}

export function acceptFeedback(id: string): Promise<void> {
  const item = db.divisionFeedback.find((f) => f.id === id);
  if (item) item.status = 'adjustment_accepted';
  return respond(undefined);
}

/** A member asks the manager to change the deadline or scope of their tasks (Mode 2). */
export function submitFeedback(memberId: string, note: string): Promise<DivisionFeedback> {
  const item: DivisionFeedback = {
    id: `fb-${db.divisionFeedback.length + 1}`,
    memberId,
    status: 'adjustment_requested',
    note,
  };
  db.divisionFeedback.push(item);
  return respond(item);
}
