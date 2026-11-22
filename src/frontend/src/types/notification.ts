import type { FeedbackReason } from './task';
import type { ProjectId } from './project';

export type NotificationType = 'info' | 'success' | 'warn';

export interface AppNotification {
    id: number;
    type: NotificationType;
    unread: boolean;
    title: string; // relevant to task_title in backend
    body: string; // relevant to note in backend
    time: string; // relevant to created_at in backend
    user_id: number;
    project_id: ProjectId | null;
    task_id: number | null;
}

export type TaskInboxEvent = 'assigned' | 'resent' | 'feedback_rejected' | 'feedback_replied' | 'submitted_for_review' | 'task_updated' | 'completed';

interface InboxItemBase {
    id: number;
    recipientId: number;
    projectId: ProjectId;
    taskId: number;
    /** Local date and time, 'YYYY-MM-DDTHH:MM'. */
    createdAt: string;
    unread: boolean;
}

/**
 * One card on the Notifications screen. Task cards are sent when a manager confirms an extracted
 * task (and when feedback on it is answered); feedback cards go only to the project's managers.
 */
export type InboxItem =
    | (InboxItemBase & { kind: 'task'; event: TaskInboxEvent; actorId: number | null; note: string | null; feedbackId?: number | null })
    | (InboxItemBase & { kind: 'feedback'; feedbackId: number; actorId?: number | null; note?: string; reason?: FeedbackReason | null });

/** An inbox card as the API returns it, with the task's current title and deadline. */
export type InboxEntry = InboxItem & { taskTitle: string; dueDate: string | null };
