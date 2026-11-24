import type { TaskStatus } from './task';

/**
 * What the assignee can answer to an inactivity check-in. The REST contract only stores
 * 'Yes' / 'No'; 'snooze' is a separate call that leaves the reminder unanswered.
 * See docs/api-contract/proactive-notification-api-contract.md.
 */
export type CheckInResponse = 'working' | 'blocked' | 'snooze';

/** Where a reminder was delivered besides the web app. */
export type ReminderChannel = 'app' | 'discord' | 'telegram';

/** Just enough of the task to render the check-in prompt without a second request. */
export interface CheckInTask {
    id: number;
    title: string;
    description: string;
    projectId: number;
    status: TaskStatus;
    /** UTC. Null when the backend did not store one. */
    assignedTime: string | null;
    dueDate: string | null;
}

/** One reminder waiting for an answer (UC 2.13). */
export interface PendingCheckIn {
    /** `[Reminder].id`; the id every respond/snooze call is addressed to. */
    reminderId: number;
    task: CheckInTask;
    memberId: number;
    /** The reminder's own message, as stored by the backend. */
    content: string;
    /** How many times this reminder has been sent. 1 is the first prompt. */
    attempt: number;
    /** True once the reminder has been re-sent (alternative flows 1 and 2). */
    isResent: boolean;
    /** When the scheduler plans to send the next one, or null. */
    nextReminderAt: string | null;
    deliveredTo: ReminderChannel[];
    /** "2 hours ago" — how long ago the task was assigned. */
    assignedAgo: string;
    /** "Due Oct 17 (Today)". */
    dueLabel: string;
}
