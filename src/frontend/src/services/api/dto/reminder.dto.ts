import type {
  PendingCheckIn,
  ReminderAudience,
  ReminderChannel,
  ReminderSettings,
  TaskStatus,
} from '@/types';
import { formatDue } from '@/utils/date';

/**
 * Direct payload received from the backend for one read-only pending reminder.
 */
export interface ReminderResponse {
  user_id: number;
  project_id: number;
  task_id: number;
  audience: ReminderAudience;
  content: string;
  // reason: string | null;
  /** UTC baseline / last-reminded timestamp. */
  date: string;
  /** 1 on the first prompt; higher once it was re-sent. */
  // attempt: number;
  // next_reminder_at: string | null;
  // delivered_to: ReminderChannel[];
  task: {
    id: number;
    title: string;
    description: string | null;
    status: TaskStatus;
    assigned_time: string | null;
    due_date: string | null;
  };
}

/** Payload of `GET`/`PATCH /api/{user_id}/projects/{project_id}/reminder-settings`. */
export interface ReminderSettingsResponse {
  interval_minutes: number;
  latest_reminder_time: string | null;
  baseline_time?: string | null;
}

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

/** "1440 minutes · 1 day" — the cadence in the unit the manager typed, plus a reading of it. */
export function cadenceLabel(minutes: number): string {
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const rest = minutes % 60;
  const parts = [
    days > 0 && `${days} day${days === 1 ? '' : 's'}`,
    hours > 0 && `${hours} hour${hours === 1 ? '' : 's'}`,
    rest > 0 && `${rest} min`,
  ].filter(Boolean);
  return `${minutes} minutes · ${parts.join(' ')}`;
}

export function toPendingCheckIn(dto: ReminderResponse): PendingCheckIn {
  return {
    taskId: dto.task_id,
    memberId: dto.user_id,
    audience: dto.audience,
    content: dto.content,
    // attempt: dto.attempt ?? 1,
    // isResent: (dto.attempt ?? 1) > 1,
    // nextReminderAt: dto.next_reminder_at ?? null,
    // deliveredTo: dto.delivered_to ?? [],
    assignedAgo: timeAgo(dto.date ?? dto.task.assigned_time),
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

export function toReminderSettings(dto: ReminderSettingsResponse): ReminderSettings {
  return {
    intervalMinutes: dto.interval_minutes,
    latestReminderTime: dto.latest_reminder_time ?? null,
  };
}