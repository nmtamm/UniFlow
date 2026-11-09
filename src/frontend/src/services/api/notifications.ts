import { db, nextId } from '@/services/mock';
import type { AppNotification, CheckInResponse, PendingCheckIn, Role } from '@/types';
import { formatDue } from '@/utils/date';
import { respond } from './client';

export function listNotifications(): Promise<AppNotification[]> {
  return respond(db.notifications);
}

export function markAllRead(): Promise<void> {
  db.notifications.forEach((n) => (n.unread = false));
  return respond(undefined);
}

/** Used by other api modules when the backend would raise an alert. */
export function pushNotification(
  notification: Omit<AppNotification, 'id' | 'unread' | 'time'>,
): void {
  db.notifications.unshift({
    ...notification,
    id: nextId('notif-'),
    unread: true,
    time: 'Just now',
  });
}

/**
 * The task waiting for an activity check-in. A manager previews the first one in the team;
 * a member only sees their own.
 */
export function getPendingCheckIn(role: Role, memberId: string): Promise<PendingCheckIn | null> {
  const record = db.pendingCheckIns.find((c) => role === 'manager' || c.memberId === memberId);
  const task = record && db.tasks.find((t) => t.id === record.taskId);
  if (!record || !task) return respond(null);
  return respond({
    task,
    memberId: record.memberId,
    assignedAgo: record.assignedAgo,
    dueLabel: `Due ${formatDue(task.dueDate)}`,
  });
}

/** Records the assignee's answer to a check-in prompt. */
export function respondToCheckIn(taskId: string, response: CheckInResponse): Promise<void> {
  const record = db.pendingCheckIns.find((c) => c.taskId === taskId);
  if (!record) return respond(undefined);
  db.checkInLog.push({ taskId, memberId: record.memberId, response });
  if (response === 'snooze') return respond(undefined);

  db.pendingCheckIns = db.pendingCheckIns.filter((c) => c !== record);
  db.notifications = db.notifications.filter((n) => n.action.kind !== 'check-in');
  const task = db.tasks.find((t) => t.id === taskId);
  if (response === 'working' && task?.status === 'todo') task.status = 'in_progress';
  if (response === 'blocked') {
    const member = db.members.find((m) => m.id === record.memberId);
    pushNotification({
      type: 'warn',
      title: `${member?.name ?? 'A member'} is blocked`,
      body: `${member?.name ?? 'The assignee'} needs help with "${task?.title ?? taskId}".`,
      action: { kind: 'navigate', label: 'View on board', to: '/tasks' },
    });
  }
  return respond(undefined);
}
