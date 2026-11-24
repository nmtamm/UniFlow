import type { AppNotification, FeedbackReason, TaskInboxEvent } from '@/types';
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
  kind: 'task' | 'feedback';
  event: TaskInboxEvent | 'feedback_received' | 'project_summary';
  actor_id: number | null;
  note: string;
  feedback_id: number | null;
  feedback_reason?: FeedbackReason | null;
  /** Set on 'reminder' and 'reminder_resent' cards (UC 2.13). */
  reminder_id?: number | null;
}

/**
 * The database triggers write one distinct sentence per event but leave `[Notification].[event]`
 * at its default, so every card arrives labelled `assigned`. The wording is what tells them
 * apart, so the client restores the real event from it. See src/database/trigger.sql.
 */
const EVENT_BY_WORDING: Array<[string, NotificationResponse['event'], 'task' | 'feedback']> = [
  ['You have new task to confirm', 'assigned', 'task'],
  ['New feedback from member', 'feedback_received', 'feedback'],
  ['Manager has recently responded', 'feedback_replied', 'task'],
  ['has been submitted for review', 'submitted_for_review', 'task'],
  ['has been marked as done', 'completed', 'task'],
  ['has been assigned to a new Sprint or Purpose', 'task_updated', 'task'],
  ['has been summarized', 'project_summary', 'task'],
];

export function classifyNotification(
  item: NotificationResponse,
): Pick<NotificationResponse, 'event' | 'kind'> {
  // A server that already labels its events keeps its own answer.
  if (item.event && item.event !== 'assigned') return { event: item.event, kind: item.kind };
  const note = item.note ?? '';
  const match = EVENT_BY_WORDING.find(([wording]) => note.includes(wording));
  if (!match) return { event: item.event ?? 'assigned', kind: item.kind ?? 'task' };
  return { event: match[1], kind: match[2] };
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
      .map((item) => ({ ...item, ...classifyNotification(item) }))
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
    title: notification.task_title ?? 'Project update',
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

// Inactivity check-ins live in ./reminders.ts, against
// docs/api-contract/proactive-notification-api-contract.md.
