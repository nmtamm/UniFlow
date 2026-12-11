import type { ExtractedTask, ProjectId, Role, SummaryModel, SummaryScope, Tone } from '@/types';
import { diffDays, formatShort, today } from '@/utils/date';

interface Viewer {
  role: Role;
  memberId: number;
  projectIds: ProjectId[];
}

/** Managers review every extracted task in scope; members only see the ones assigned to them. */
export function visibleExtractedTasks(tasks: ExtractedTask[], viewer: Viewer): ExtractedTask[] {
  return tasks.filter(
    (t) =>
      viewer.projectIds.includes(t.projectId) &&
      (viewer.role.toLowerCase() === 'manager' || t.assigneeId === viewer.memberId),
  );
}

/** Sidebar badge: tasks waiting for the manager's confirmation, or for the member's readiness. */
export function pendingCount(tasks: ExtractedTask[], role: Role): number {
  return tasks.filter((t) => (role === 'manager' ? !t.confirmed : !t.memberReady)).length;
}

export function dueTag(
  dueDate: string | null,
  now: string = today(),
): { label: string; tone: Tone } {
  if (!dueDate) return { label: 'No due date', tone: 'amber' };
  const days = diffDays(now, dueDate);
  if (days <= 0)
    return { label: days === 0 ? 'Due today' : `Overdue (${formatShort(dueDate)})`, tone: 'red' };
  if (days === 1) return { label: `Due ${formatShort(dueDate)}`, tone: 'amber' };
  return { label: `Due ${formatShort(dueDate)}`, tone: 'klein' };
}

/**
 * Whether a candidate's deadline is already in the past.
 *
 * A candidate whose deadline has passed must not be confirmed: confirming it would create a
 * `pending-accept` task the assignee cannot deliver on time, and the forward-only status
 * trigger gives no way back. The deadline has to be edited first. "Due today" is still on
 * time, so only dates strictly before today count.
 */
export function isOverdue(dueDate: string | null | undefined, now: string = today()): boolean {
  if (!dueDate) return false;
  return diffDays(now, dueDate) < 0;
}

/**
 * What still stands between a candidate and Confirm, in the order a manager should fix it.
 *
 * One list, used by both the card's rail colour and the Confirm button, so the green border
 * means exactly "this one can be confirmed" and never more. It used to be computed twice —
 * the card only checked the assignee and the deadline, so a candidate the chat gave no
 * deadline at all came out green while Confirm was happy to take it.
 */
export function confirmBlockers(
  task: Pick<ExtractedTask, 'assigneeId' | 'dueDate'>,
  now: string = today(),
): string[] {
  const blockers: string[] = [];
  // `?? null` is not enough here: a payload missing the key gives undefined, and `=== null`
  // let that through as "assigned".
  if (!task.assigneeId) blockers.push('Needs an assignee');
  if (!task.dueDate) blockers.push('Needs a deadline');
  else if (isOverdue(task.dueDate, now)) blockers.push('The deadline has passed');
  return blockers;
}

/** True when nothing blocks Confirm: an assignee, and a deadline that has not passed. */
export function canConfirm(
  task: Pick<ExtractedTask, 'assigneeId' | 'dueDate'>,
  now: string = today(),
): boolean {
  return confirmBlockers(task, now).length === 0;
}

const SCOPE_TOKENS: Record<SummaryScope, number> = { buffer: 1200, '24h': 2900, custom: 1800 };

/** Estimated token use shown before the manager confirms an AI summary. */
export function estimateTokens(
  scope: SummaryScope,
  model: SummaryModel,
): { tokens: number; cost: string } {
  const base = SCOPE_TOKENS[scope];
  const tokens = model === 'Qwen2.5-7B' ? Math.round(base * 1.2) : base;
  return { tokens, cost: (tokens * 0.00000015).toFixed(4) };
}

/** A task the AI found in a conversation, as shown in the summary's deadline timeline. */
export interface DeadlineItem {
  id: number;
  title: string;
  assigneeId: number | null;
  /** Null means the chat gave no deadline. */
  dueDate: string | null;
  confirmed: boolean;
  memberReady: boolean;
}

export interface DeadlineGroup<T> {
  /** Null collects the tasks whose chat gave no deadline. */
  dueDate: string | null;
  tasks: T[];
}

/** Tasks grouped by due date, earliest first; tasks without a deadline come last. */
export function groupByDeadline<T extends { dueDate: string | null }>(
  tasks: T[],
): DeadlineGroup<T>[] {
  const byDate = new Map<string | null, T[]>();
  for (const task of tasks) {
    const group = byDate.get(task.dueDate);
    if (group) group.push(task);
    else byDate.set(task.dueDate, [task]);
  }
  return [...byDate.entries()]
    .map(([dueDate, grouped]) => ({ dueDate, tasks: grouped }))
    .sort(byDueDate);
}

/** "Today", "Tomorrow", "In 3 days" or "2 days overdue" for a deadline group heading. */
export function relativeDeadline(dueDate: string, now: string = today()): string {
  const days = diffDays(now, dueDate);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1) return `In ${days} days`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

/** Sort comparator: earliest deadline first, tasks without a deadline last. */
export function byDueDate(a: { dueDate: string | null }, b: { dueDate: string | null }): number {
  if (a.dueDate === b.dueDate) return 0;
  if (a.dueDate === null) return 1;
  if (b.dueDate === null) return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

/** Whole minutes left before another summary may run; 0 when the cooldown has passed. */
export function cooldownMinutesLeft(
  lastSummarizedAt: number | null,
  cooldownMinutes: number,
  now: number,
): number {
  if (lastSummarizedAt === null) return 0;
  const leftMs = lastSummarizedAt + cooldownMinutes * 60_000 - now;
  return leftMs > 0 ? Math.ceil(leftMs / 60_000) : 0;
}

/**
 * Renders the backend's UTC checkpoint in the reader's local time.
 * Returns an empty string before the first summary exists.
 */
export function formatCheckpoint(iso: string | null | undefined): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** `90` -> `1m 30s`, for the Retry-After countdown. */
export function formatRetryDelay(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (!minutes) return `${rest}s`;
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
}
