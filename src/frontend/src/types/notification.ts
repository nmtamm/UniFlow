import type { FeedbackReason } from './task';
import type { ProjectId } from './project';

export type NotificationType = 'info' | 'success' | 'warn';
export type InvitationStatus = 'pending' | 'accepted' | 'declined';

export interface AppNotification {
    invitationStatus?: InvitationStatus;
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

export type TaskInboxEvent =
    | 'assigned'
    | 'resent'
    | 'feedback_rejected'
    | 'feedback'
    | 'submitted_for_review'
    | 'task_updated'
    | 'rework-requested'
    | 'completed'
    /** First inactivity check-in prompt (UC 2.13). */
    | 'reminder'
    /** Any later prompt for the same task, after a missed or negative answer. */
    | 'reminder_resent'
    | 'reply'
    | 'summary_created';

interface InboxItemBase {
    id: number;
    recipientId: number;
    projectId: ProjectId;
    taskId: number | null;
    /** Local date and time, 'YYYY-MM-DDTHH:MM'. */
    createdAt: string;
    unread: boolean;
}

/**
 * One card on the Notifications screen. Task cards are sent when a manager confirms an extracted
 * task (and when feedback on it is answered); feedback cards go only to the project's managers.
 */
type TaskInboxItem = InboxItemBase & (
    | { kind: 'task'; event: TaskInboxEvent; actorId: number | null; note: string | null; feedbackId?: number | null }
    /** `feedbackId` is null when the server could not name which feedback the card refers to. */
    | { kind: 'feedback'; feedbackId: number | null; actorId?: number | null; note?: string; reason?: FeedbackReason | null });

type PerformanceReviewInboxItem = InboxItemBase & { kind: 'performance_review'; taskId: null; note: string };

type InvitationInboxItem = InboxItemBase & {
    kind: 'project_invitation';
    taskId: null;
    note: string;
    invitationStatus: InvitationStatus;
};

export type InboxItem = TaskInboxItem | PerformanceReviewInboxItem | InvitationInboxItem;

export type InboxEntry =
    | (TaskInboxItem & { taskTitle: string; dueDate: string | null })
    | PerformanceReviewInboxItem
    | InvitationInboxItem;
