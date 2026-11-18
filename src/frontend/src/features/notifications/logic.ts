import type { FeedbackReason, InboxItem, ProjectId, Role, TaskFeedbackStatus, Tone } from '@/types';
import { diffDays, formatShort, today } from '@/utils/date';

export type InboxFilter = 'all' | 'task' | 'feedback';
export type InboxDay = 'Today' | 'Yesterday' | 'Earlier';

export type ProjectRoles = string;

export function isManagerOf(
  roles: ProjectRoles,
  projectId: ProjectId,
  memberId: number,
): boolean {
  console.log(`Checking if member ${memberId} is a manager of project ${projectId} with roles: ${roles}`);
  // Tam: Since I already adjust roles to only return the role of current user in the current project, so it has one value only. Based on that to return whether that user is manager or not
  if (!roles) {
    console.warn(`No roles found for member ${memberId} in project ${projectId}`);
    return false;
  }
  return roles.toLocaleLowerCase() === 'manager';
}

/**
 * Cards for the current project scope. Feedback cards only show in projects the person manages,
 * so a member never sees them even if one was addressed to them earlier.
 */
export function visibleInbox<T extends InboxItem>(
  items: T[],
  viewer: { memberId: number; projectIds: ProjectId[]; roles: ProjectRoles },
  filter: InboxFilter = 'all',
): T[] {
  return items.filter(
    (item) =>
      item.recipientId === viewer.memberId &&
      viewer.projectIds.includes(item.projectId) &&
      (item.kind === 'task' || isManagerOf(viewer.roles, item.projectId, viewer.memberId)) &&
      (filter === 'all' || item.kind === filter),
  );
}

export function inboxDay(createdAt: string, now: string = today()): InboxDay {
  const days = diffDays(createdAt.slice(0, 10), now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return 'Earlier';
}

/** "14:30" for today and yesterday, "Oct 15" for anything older. */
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
