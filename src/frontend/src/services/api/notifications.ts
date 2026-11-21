import { db, nextId } from '@/services/mock';
import type { AppNotification, CheckInResponse, PendingCheckIn, Role } from '@/types';
import { formatDue } from '@/utils/date';
import { respond } from './client';
const API_URL = 'http://localhost:8000/api';
import axios from 'axios';
import { fail } from './client';

export async function listNotifications(user_id: number): Promise<AppNotification[]> {
  const response = await axios.get(`${API_URL}/${user_id}/notifications`);
  if (!response.data.success) {
    throw new Error(response.data.message || 'Failed to fetch notifications');
  }
  const result = response.data.notifications;
  const refinedNotifications: AppNotification[] = result.map((notification: any) => ({
    id: notification.id,
    type: 'info',
    unread: notification.unread,
    title: notification.task_title,
    body: notification.note,
    time: notification.created_at,
    user_id: notification.user_id,
    project_id: notification.project_id,
    task_id: notification.task_id,
  }));
  return refinedNotifications;
}

export async function markAllRead(user_id: number, project_id: number): Promise<any> {
  const response = await axios.post(`${API_URL}/${user_id}/projects/${project_id}/notifications/mark-all-read`);
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to mark all notifications as read.');
  }
}


/**
 * The task waiting for an activity check-in. A manager previews the first one in the team;
 * a member only sees their own.
 */
export function getPendingCheckIn(role: Role, memberId: number): Promise<PendingCheckIn | null> {
  // const record = db.pendingCheckIns.find((c) => role === 'manager' || c.memberId === memberId);
  // const task = record && db.tasks.find((t) => t.id === record.taskId);
  // if (!record || !task) return respond(null);
  // return respond({
  //   task,
  //   memberId: record.memberId,
  //   assignedAgo: record.assignedAgo,
  //   dueLabel: `Due ${formatDue(task.dueDate)}`,
  // });
  return respond(null);
}

/** Records the assignee's answer to a check-in prompt. */
export function respondToCheckIn(taskId: number, response: CheckInResponse): Promise<void> {
  // const record = db.pendingCheckIns.find((c) => c.taskId === taskId);
  // if (!record) return respond(undefined);
  // db.checkInLog.push({ taskId, memberId: record.memberId, response });
  // if (response === 'snooze') return respond(undefined);

  // db.pendingCheckIns = db.pendingCheckIns.filter((c) => c !== record);
  // db.notifications = db.notifications.filter((n) => n.action.kind !== 'check-in');
  // const task = db.tasks.find((t) => t.id === taskId);
  // if (response === 'working' && task?.status === 'todo') task.status = 'in_progress';
  // if (response === 'blocked') {
  //   const member = db.members.find((m) => m.id === record.memberId);
  // }
  return respond(undefined);
}
