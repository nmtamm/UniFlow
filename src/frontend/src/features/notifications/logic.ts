import type { FeedbackReason, InboxItem, ProjectId, TaskFeedbackStatus, Tone } from '@/types';
import { diffDays, formatShort, today } from '@/utils/date';

export type InboxFilter = 'all' | 'task' | 'feedback';
export type InboxDay = 'Today' | 'Yesterday' | 'Earlier';

export function isManagerRole(role: string | { role?: string } | null | undefined): boolean {
  return (typeof role === 'string' ? role : role?.role)?.toLowerCase() === 'manager';
}

/**
 * Cards for the current project scope. Feedback cards only show in projects the person manages,
 * so a member never sees them even if one was addressed to them earlier.
 */
export function visibleInbox<T extends InboxItem>(
  items: T[],
  viewer: { memberId: number; projectIds: ProjectId[]; managedProjects: ReadonlySet<ProjectId> },
  filter: InboxFilter = 'all',
): T[] {
  return items.filter(
    (item) =>
      item.recipientId === viewer.memberId &&
      viewer.projectIds.includes(item.projectId) &&
      (item.kind === 'task' || viewer.managedProjects.has(item.projectId)) &&
      (filter === 'all' || item.kind === filter),
  );
}

export function inboxDay(createdAt: string, now: string = today()): InboxDay {
  const days = diffDays(createdAt.slice(0, 10), now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return 'Earlier';
}

/** Return the time for recent notifications and the date for older ones. */
export function inboxTime(createdAt: string, now: string = today()): string {
  return inboxDay(createdAt, now) === 'Earlier'
    ? formatShort(createdAt.slice(0, 10))
    : createdAt.slice(11, 16);
}

/** Groups items (already newest first) under Today, Yesterday and Earlier, skipping empty days. */
export function groupInboxByDay<T extends { createdAt: string }>(
  items: T[],
  now: string = today(),
): Array<{ day: InboxDay; items: T[] }> {
  const days: InboxDay[] = ['Today', 'Yesterday', 'Earlier'];
  return days
    .map((day) => ({ day, items: items.filter((item) => inboxDay(item.createdAt, now) === day) }))
    .filter((group) => group.items.length > 0);
}

export const REASON_LABEL: Record<FeedbackReason, string> = {
  deadline: 'Deadline',
  scope: 'Scope',
  assignee: 'Assignee',
  other: 'Other',
};

export const FEEDBACK_STATUS: Record<TaskFeedbackStatus, { label: string; tone: Tone }> = {
  open: { label: 'Waiting for manager', tone: 'amber' },
  resent: { label: 'Resent', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
};
