import type {
  AppNotification,
  CheckInResponse,
  FeedbackReason,
  PendingCheckIn,
  Role,
  TaskInboxEvent,
} from '@/types';
import { apiRoot as API_URL, respond, sessionConfig } from './client';
import axios from 'axios';

interface NotificationResponse {
  id: number;
  user_id: number;
  project_id: number;
  task_id: number | null;
  created_at: string;
  unread: boolean;
  task_title: string;
  due_date: string | null;
  kind: 'task' | 'feedback';
  event: TaskInboxEvent | 'feedback_received' | 'project_summary';
  actor_id: number | null;
  note: string;
  feedback_id: number | null;
  feedback_reason?: FeedbackReason | null;
}

export async function readNotifications(userId: number): Promise<NotificationResponse[]> {
  const { data } = await axios.get<
    | NotificationResponse[]
    | { success: boolean; notifications?: NotificationResponse[]; message?: string }
  >(`${API_URL}/${userId}/notifications`, sessionConfig());
  if (Array.isArray(data)) return data;
  if (!data.success || !Array.isArray(data.notifications)) {
    throw new Error(data.message || 'Failed to fetch notifications.');
  }
  return data.notifications;
}

export async function listNotifications(user_id: number): Promise<AppNotification[]> {
  const notifications = await readNotifications(user_id);
  return notifications.map((notification) => ({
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
}

export async function markAllRead(user_id: number, project_id: number): Promise<void> {
  const response = await axios.post<{ success?: boolean; message?: string }>(
    `${API_URL}/${user_id}/projects/${project_id}/notifications/mark-all-read`,
    undefined,
    sessionConfig(),
  );
  if (!response.data.success)
    throw new Error(response.data.message || 'Failed to mark all notifications as read.');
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
