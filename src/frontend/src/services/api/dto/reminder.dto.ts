import type { CheckInResponse, PendingCheckIn, ReminderChannel, TaskStatus } from '@/types';
import { formatDue } from '@/utils/date';

/**
 * Direct payload received from the backend for one inactivity reminder.
 * See docs/api-contract/proactive-notification-api-contract.md.
 */
export interface ReminderResponse {
  id: number;
  user_id: number;
  project_id: number;
  task_id: number;
  content: string;
  reason: string | null;
  /** Null while the reminder is still waiting for an answer. */
  response: 'Yes' | 'No' | null;
  /** UTC. When this reminder was last sent. */
  date: string;
  /** 1 on the first prompt; higher once the scheduler re-sent it. */
  attempt: number;
  next_reminder_at: string | null;
  snoozed_until: string | null;
  delivered_to: ReminderChannel[];
  task: {
    id: number;
    title: string;
    description: string | null;
    status: TaskStatus;
    assigned_time: string | null;
    due_date: string | null;
  };
}

/** Body of `POST /api/reminders/{id}/respond`. */
export interface RespondInput {
  response: 'Yes' | 'No';
  note: string | null;
}

/** Body of `POST /api/reminders/{id}/snooze`. */
export interface SnoozeInput {
  minutes: number;
}

export interface RespondResponse {
  reminder: ReminderResponse;
  /** The task's status after the call, so the client never guesses. */
  task_status: TaskStatus;
}

/**
 * The only place the three UI answers meet the two values `CK_Reminder_Response` allows.
 * 'snooze' writes no response at all and goes to the snooze endpoint instead.
 */
export const REMINDER_ANSWER: Record<CheckInResponse, 'Yes' | 'No' | null> = {
  working: 'Yes',
  blocked: 'No',
  snooze: null,
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now" / "25 minutes ago" / "2 hours ago" / "3 days ago". */
export function timeAgo(iso: string | null, now: number = Date.now()): string {
  if (!iso) return 'a while ago';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'a while ago';
  const elapsed = Math.max(0, now - then);
  if (elapsed < MINUTE) return 'just now';
  const [value, unit] =
    elapsed < HOUR
      ? [Math.floor(elapsed / MINUTE), 'minute']
      : elapsed < DAY
        ? [Math.floor(elapsed / HOUR), 'hour']
        : [Math.floor(elapsed / DAY), 'day'];
  return `${value} ${unit}${value === 1 ? '' : 's'} ago`;
}

export function toPendingCheckIn(dto: ReminderResponse): PendingCheckIn {
  return {
    reminderId: dto.id,
    memberId: dto.user_id,
    content: dto.content,
    attempt: dto.attempt ?? 1,
    isResent: (dto.attempt ?? 1) > 1,
    nextReminderAt: dto.next_reminder_at ?? null,
    deliveredTo: dto.delivered_to ?? [],
    assignedAgo: timeAgo(dto.task.assigned_time),
    // formatDue compares against a plain 'YYYY-MM-DD' today, so drop the time part first.
    dueLabel: dto.task.due_date
      ? `Due ${formatDue(dto.task.due_date.slice(0, 10))}`
      : 'No due date',
    task: {
      id: dto.task.id,
      title: dto.task.title,
      description: dto.task.description ?? '',
      projectId: dto.project_id,
      status: dto.task.status,
      assignedTime: dto.task.assigned_time ?? null,
      dueDate: dto.task.due_date ?? null,
    },
  };
}
