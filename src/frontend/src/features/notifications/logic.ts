import type { FeedbackReason, InboxItem, ProjectId, TaskFeedbackStatus, Tone } from '@/types';
import { diffDays, formatMedium, formatShort, localDateKey, localTime, today } from '@/utils/date';

export type InboxFilter = 'all' | InboxItem['kind'];
export type InboxDay = 'Today' | 'Yesterday' | 'Earlier';

export function isManagerRole(role: string | { role?: string } | null | undefined): boolean {
  return (typeof role === 'string' ? role : role?.role)?.toLowerCase() === 'manager';
}

export function isFeedbackNotification(item: InboxItem): boolean {
  if (item.kind === 'feedback') return true;
  if (item.kind !== 'task') return false;
  return (
    item.feedbackId != null ||
    item.event === 'reply' ||
    item.event === 'feedback_rejected' ||
    item.event === 'resent'
  );
}

/**
 * Cards for the current project scope. Feedback cards only show in projects the person manages,
 * so a member never sees them even if one was addressed to them earlier. Feedback notifications
 * for completed tasks are hidden because the backend clears task feedback once a task is done.
 * Invitations belong to no project the person is in yet, so a single project never lists them.
 */
export function visibleInbox<T extends InboxItem>(
  items: T[],
  viewer: {
    memberId: number;
    projectIds: ProjectId[];
    showInvitations: boolean;
    managedProjects: ReadonlySet<ProjectId>;
    completedTaskIds?: ReadonlySet<number>;
  },
  filter: InboxFilter = 'all',
): T[] {
  return items.filter(
    (item) =>
      item.recipientId === viewer.memberId &&
      (item.kind === 'project_invitation'
        ? viewer.showInvitations
        : viewer.projectIds.includes(item.projectId)) &&
      // (item.kind === 'task' || viewer.managedProjects.has(item.projectId)) &&
      !(
        item.taskId !== null &&
        viewer.completedTaskIds?.has(item.taskId) &&
        isFeedbackNotification(item)
      ) &&
      // !(viewer.completedTaskIds?.has(item.taskId) && isFeedbackNotification(item)) &&
      (filter === 'all' || item.kind === filter),
  );
}

export function inboxDay(createdAt: string, now: string = today()): InboxDay {
  const days = diffDays(localDateKey(createdAt), now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return 'Earlier';
}

/** Return the time for recent notifications and the date for older ones. */
export function inboxTime(createdAt: string, now: string = today()): string {
  return inboxDay(createdAt, now) === 'Earlier'
    ? formatShort(localDateKey(createdAt))
    : localTime(createdAt);
}

/** "Sent today at 09:00": when an invitation arrived, spelled out for the pop-up. */
export function invitationSentLabel(createdAt: string, now: string = today()): string {
  const day = inboxDay(createdAt, now);
  if (day === 'Earlier') return `Sent on ${formatMedium(localDateKey(createdAt))}`;
  return `Sent ${day.toLowerCase()} at ${localTime(createdAt)}`;
}

/**
 * The names inside the server's "<inviter> invited you to join <project> as a member." sentence.
 * Null when the wording differs, so the caller can show the sentence as it came.
 */
export function parseInvitation(message: string): { inviter: string; project: string } | null {
  const match = /^(.+?) invited you to join (.+) as a member\.$/.exec(message.trim());
  return match && { inviter: match[1], project: match[2] };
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

/**
 * "in about 1 day" — how long until the next reminder on the project's cadence, for the
 * line that replaced the snooze button (a per-reminder snooze is impossible now that the
 * reminder clock is per project).
 */
export function nextReminderLabel(iso: string | null, now: number = Date.now()): string | null {
  if (!iso) return null;
  const due = new Date(iso).getTime();
  if (Number.isNaN(due)) return null;
  const minutes = Math.round((due - now) / 60_000);
  if (minutes <= 0) return 'any moment now';
  if (minutes < 60) return `in about ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in about ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `in about ${days} day${days === 1 ? '' : 's'}`;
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
  feedback_rejected: { label: 'Rejected', tone: 'red' },
  closed: { label: 'Closed', tone: 'ghost' },
};
