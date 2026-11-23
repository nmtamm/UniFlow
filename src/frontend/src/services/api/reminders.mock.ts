// Stands in for the proactive-notification backend until the reminder scheduler is connected.
// It answers the exact shape of docs/api-contract/proactive-notification-api-contract.md,
// including its error statuses, so the screen exercises the real client and no UI changes
// when VITE_PROACTIVE_API flips to true.
import { AxiosError, AxiosHeaders } from 'axios';
import { respond } from './client';
import type { ReminderResponse, RespondInput, RespondResponse } from './dto/reminder.dto';

const HOURS = 60 * 60 * 1000;

/** The demo reminder: a to-do task assigned two hours ago with no reaction since. */
function seedReminder(userId: number): ReminderResponse {
  const now = Date.now();
  return {
    id: 1201,
    user_id: userId,
    project_id: 1,
    task_id: 104,
    content:
      'No activity detected on "Review interactive prototype HTML draft" since it was assigned. Confirm if you are working on it.',
    reason: 'Inactivity check-in',
    response: null,
    date: new Date(now).toISOString(),
    attempt: 1,
    next_reminder_at: new Date(now + 2 * HOURS).toISOString(),
    snoozed_until: null,
    delivered_to: ['app', 'discord'],
    task: {
      id: 104,
      title: 'Review interactive prototype HTML draft',
      description:
        'Walk through the clay-style prototype, note the screens that drift from the design system, and leave comments for the UI team.',
      status: 'to-do',
      assigned_time: new Date(now - 2 * HOURS).toISOString(),
      due_date: new Date(now + 26 * HOURS).toISOString(),
    },
  };
}

const reminders = new Map<number, ReminderResponse>();

function stateFor(userId: number): ReminderResponse {
  const existing = reminders.get(userId);
  if (existing) return existing;
  const fresh = seedReminder(userId);
  reminders.set(userId, fresh);
  return fresh;
}

function find(reminderId: number): ReminderResponse | undefined {
  return [...reminders.values()].find((reminder) => reminder.id === reminderId);
}

export function resetRemindersMock(): void {
  reminders.clear();
}

function httpError(status: number, detail: string) {
  const error = new AxiosError(detail);
  error.response = {
    status,
    statusText: '',
    data: { detail },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  } as never;
  return error;
}

/** A reminder is pending while it has no answer and is not snoozed. */
function isPending(reminder: ReminderResponse, now: number): boolean {
  if (reminder.response !== null) return false;
  return !reminder.snoozed_until || new Date(reminder.snoozed_until).getTime() <= now;
}

export function mockListReminders(
  userId: number,
  options: { projectId?: number; scope?: 'self' | 'team' } = {},
): Promise<ReminderResponse[]> {
  const mine = stateFor(userId);
  const now = Date.now();
  // 'team' would list other members' reminders; the demo only knows this one.
  const rows = options.scope === 'team' ? [...reminders.values()] : [mine];
  return respond(
    rows.filter(
      (reminder) =>
        isPending(reminder, now) &&
        (options.projectId === undefined || reminder.project_id === options.projectId),
    ),
  );
}

export function mockRespondToReminder(
  reminderId: number,
  body: RespondInput,
): Promise<RespondResponse> {
  const reminder = find(reminderId);
  if (!reminder) return Promise.reject(httpError(404, 'Reminder not found.'));
  if (reminder.response !== null) {
    return Promise.reject(
      httpError(409, 'This reminder was already answered, possibly from the chat bot.'),
    );
  }

  const answered: ReminderResponse = { ...reminder, response: body.response };
  if (body.response === 'Yes') {
    // Confirming activity promotes the task, and the reminder leaves the pending list.
    reminder.response = 'Yes';
    reminder.next_reminder_at = null;
    reminder.task.status = reminder.task.status === 'to-do' ? 'on-going' : reminder.task.status;
    answered.task = { ...reminder.task };
    return respond({ reminder: answered, task_status: reminder.task.status });
  }

  // "No" is recorded, then the scheduler re-sends the prompt (alternative flow 2).
  const now = Date.now();
  reminder.attempt += 1;
  reminder.date = new Date(now).toISOString();
  reminder.next_reminder_at = new Date(now + 2 * HOURS).toISOString();
  reminder.snoozed_until = null;
  return respond({ reminder: answered, task_status: reminder.task.status });
}

export function mockSnoozeReminder(reminderId: number, minutes: number): Promise<ReminderResponse> {
  const reminder = find(reminderId);
  if (!reminder) return Promise.reject(httpError(404, 'Reminder not found.'));
  if (reminder.response !== null) {
    return Promise.reject(
      httpError(409, 'This reminder was already answered, possibly from the chat bot.'),
    );
  }
  const until = new Date(Date.now() + minutes * 60_000).toISOString();
  reminder.snoozed_until = until;
  reminder.next_reminder_at = until;
  return respond({ ...reminder });
}
