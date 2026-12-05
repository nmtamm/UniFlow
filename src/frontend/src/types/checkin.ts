import type { TaskStatus } from './task';

/**
 * What the assignee can answer to a reminder. The REST contract stores no answer at all
 * now that [Reminder] is gone: 'working' promotes the task, 'blocked' records a note for
 * the managers. See prepared_docs/api-contract/proactive-notification-api-contract.md.
 */
export type CheckInResponse = 'working' | 'blocked';

/** Who a reminder is aimed at, which is also who may answer it. */
export type ReminderAudience = 'member' | 'manager';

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

/**
 * One pending reminder (UC 2.13). A reminder is derived from the task's status, so it is
 * keyed by the task plus the audience it is aimed at — there is no reminder id.
 */
export interface PendingCheckIn {
    /** `[Task].id`; the id every respond call is addressed to. */
    taskId: number;
    task: CheckInTask;
    memberId: number;
    /** 'member' prompts the assignee; 'manager' asks for a review and is read-only. */
    audience: ReminderAudience;
    /** The reminder's own message, as composed by the backend. */
    content: string;
    /** How many times this reminder has been sent. 1 is the first prompt. */
    // attempt: number;
    /** True once the reminder has been re-sent. */
    // isResent: boolean;
    /** When the next one is due, on the project's cadence. */
    // nextReminderAt: string | null;
    // deliveredTo: ReminderChannel[];
    /** "2 hours ago" — how long ago the task was assigned. */
    assignedAgo: string;
    /** "Due Oct 17 (Today)". */
    dueLabel: string;
}

/** A project's reminder cadence, read and written by its managers. */
export interface ReminderSettings {
    /** Whole minutes between two reminders. At least 30; defaults to 1440 (one day). */
    intervalMinutes: number;
    /** UTC moment of the project's last sweep, or null when it has never run. */
    latestReminderTime: string | null;
}
