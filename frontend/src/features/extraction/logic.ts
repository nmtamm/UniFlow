import type { ExtractedTask, ProjectId, Role, SummaryModel, SummaryScope, Tone } from '@/types';
import { diffDays, formatShort, today } from '@/utils/date';

interface Viewer {
  role: Role;
  memberId: string;
  projectIds: ProjectId[];
}

/** Managers review every extracted task in scope; members only see the ones assigned to them. */
export function visibleExtractedTasks(tasks: ExtractedTask[], viewer: Viewer): ExtractedTask[] {
  return tasks.filter(
    (t) =>
      viewer.projectIds.includes(t.projectId) &&
      (viewer.role === 'manager' || t.assigneeId === viewer.memberId),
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
