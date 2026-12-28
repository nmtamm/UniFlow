import type { AppNotification, FeedbackReason, InvitationStatus, TaskInboxEvent } from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import axios from 'axios';

interface NotificationResponse {
  id: number;
  user_id: number;
  project_id: number;
  task_id: number | null;
  created_at: string;
  unread: boolean;
  /** Null on a project-level notification, which has no task. */
  task_title: string | null;
  due_date: string | null;
  kind: 'task' | 'feedback' | 'project_invitation';
  invitation_status?: InvitationStatus | null;
  event: TaskInboxEvent | 'feedback_received' | 'project_summary' | 'performance_review_reminder' | 'project_invitation';
  actor_id: number | null;
  note: string;
  feedback_id: number | null;
  feedback_reason?: FeedbackReason | null;
}

export function classifyNotification(
  item: NotificationResponse,
): Pick<NotificationResponse, 'event' | 'kind'> {
  return { event: item.event ?? 'assigned', kind: item.kind ?? 'task' };
}

/**
 * The database stores UTC, but this endpoint can leave the offset off, and a browser reads such a
 * timestamp as local time.
 */
function asUtc(timestamp: string): string {
  return /T[\d:.]+$/.test(timestamp) ? `${timestamp}Z` : timestamp;
}

export async function readNotifications(userId: number): Promise<NotificationResponse[]> {
  const { data } = await axios.get<
    | NotificationResponse[]
    | { success: boolean; notifications?: NotificationResponse[]; message?: string }
  >(`${API_URL}/${userId}/notifications`, sessionConfig());
  const rows = Array.isArray(data) ? data : data.notifications;
  if (!Array.isArray(rows)) {
    throw new Error((Array.isArray(data) ? '' : data.message) || 'Failed to fetch notifications.');
  }
  return (
    rows
      .map((item) => ({
        ...item,
        ...classifyNotification(item),
        created_at: asUtc(item.created_at),
        due_date: item.due_date && asUtc(item.due_date),
      }))
      // `get_notifications` has no ORDER BY and answers oldest first, while every screen reads
      // top to bottom as newest first. Timestamps are ISO, so they sort as text; the id breaks
      // ties between notifications a single trigger raised in the same moment.
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
  );
}

/** Reminder and rejection cards read as warnings; the rest are neutral. */
const TONE_OF: Partial<Record<NotificationResponse['event'], AppNotification['type']>> = {
  reminder: 'warn',
  reminder_resent: 'warn',
  feedback_rejected: 'warn',
  completed: 'success',
};

export async function listNotifications(user_id: number): Promise<AppNotification[]> {
  const notifications = await readNotifications(user_id);
  return notifications.map((notification) => ({
    id: notification.id,
    type: TONE_OF[notification.event] ?? 'info',
    unread: notification.unread,
    // A project-level card (an AI summary, say) names no task.
    title: notification.event === 'project_invitation' ? 'Project invitation' : notification.task_title ?? 'Project update',
    ...(notification.invitation_status && { invitationStatus: notification.invitation_status }),
    body: notification.note,
    time: notification.created_at,
    user_id: notification.user_id,
    project_id: notification.project_id,
    task_id: notification.task_id,
  }));
}

export async function respondToInvitation(userId: number, projectId: number, decision: 'accept' | 'decline') {
  const { data } = await axios.post<{ status: InvitationStatus }>(
    `${API_URL}/${userId}/projects/${projectId}/invitations/respond`,
    { decision },
    sessionConfig(),
  );
  return data.status;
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

export async function markRead(
  userId: number,
  projectId: number,
  notificationId: number,
): Promise<void> {
  const { data } = await axios.post<{ success?: boolean; message?: string }>(
    `${API_URL}/${userId}/projects/${projectId}/notifications/${notificationId}/mark-read`,
    undefined,
    sessionConfig(),
  );
  if (!data.success) throw new Error(data.message || 'Failed to mark notification as read.');
}
