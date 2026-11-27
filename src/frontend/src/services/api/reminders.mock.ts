// Stands in for the proactive-notification backend until the reminder sweep is connected.
// It answers the exact shape of
// prepared_docs/api-contract/proactive-notification-api-contract.md, including its error
// statuses, so the screen exercises the real client and no UI changes when
// VITE_PROACTIVE_API flips to true.
import { AxiosError, AxiosHeaders } from 'axios';
import type { TaskStatus } from '@/types';
import { respond } from './client';
import type {
  ReminderResponse,
  ReminderSettingsResponse,
  RespondInput,
  RespondResponse,
} from './dto/reminder.dto';

const HOURS = 60 * 60 * 1000;
const DEFAULT_INTERVAL_MINUTES = 1440;
const MIN_INTERVAL_MINUTES = 30;
const MAX_INTERVAL_MINUTES = 43200;

/** The two reminder windows, mirroring the service. Neither looks at the due date. */
const MEMBER_WINDOW: TaskStatus[] = ['to-do', 'on-going', 'rework_requested'];
const MANAGER_WINDOW: TaskStatus[] = ['in-review'];

interface MockTask {
  id: number;
  userId: number;
  projectId: number;
  title: string;
  description: string;
  status: TaskStatus;
  assignedHoursAgo: number;
  dueInHours: number;
  parentTaskId: number | null;
  attempt: number;
  deliveredTo: ReminderResponse['delivered_to'];
}

const MEMBER_CONTENT: Partial<Record<TaskStatus, string>> = {
  'to-do':
    'No activity detected on "{title}" since it was assigned. Confirm if you are working on it.',
  'on-going': '"{title}" is still in progress. Submit it for review once it is ready.',
  rework_requested:
    '"{title}" was sent back for rework. Submit it for review again once it is ready.',
};
const MANAGER_CONTENT = '"{title}" has been waiting for your review since it was submitted.';

/** Both windows for one account: three member tasks (one a rework pair) and one to review. */
function seedTasks(userId: number): MockTask[] {
  const base = userId * 100;
  const parentId = base + 3;
  return [
    {
      id: base + 1,
      userId,
      projectId: 1,
      title: 'Review interactive prototype HTML draft',
      description:
        'Walk through the clay-style prototype, note the screens that drift from the design system, and leave comments for the UI team.',
      status: 'to-do',
      assignedHoursAgo: 26,
      dueInHours: 26,
      parentTaskId: null,
      attempt: 1,
      deliveredTo: ['app', 'discord'],
    },
    {
      id: base + 2,
      userId,
      projectId: 1,
      title: 'Wire the reminder cadence dialog',
      description: 'Minute-accurate input with a 30-minute floor, defaulting to one day.',
      status: 'on-going',
      assignedHoursAgo: 50,
      dueInHours: 70,
      parentTaskId: null,
      attempt: 2,
      deliveredTo: ['app'],
    },
    {
      id: parentId,
      userId,
      projectId: 1,
      title: 'Finalize the API contract',
      description: 'Sent back for rework by the manager.',
      status: 'rework_requested',
      assignedHoursAgo: 96,
      dueInHours: 20,
      parentTaskId: null,
      attempt: 1,
      deliveredTo: ['app'],
    },
    {
      id: base + 4,
      userId,
      projectId: 1,
      title: 'Rework task from task Finalize the API contract',
      description: 'Add the 409 payload example and re-check the upload rule.',
      status: 'to-do',
      assignedHoursAgo: 8,
      dueInHours: 40,
      parentTaskId: parentId,
      attempt: 1,
      deliveredTo: ['app'],
    },
    {
      id: base + 5,
      userId,
      projectId: 1,
      title: 'Validate the keyboard flow',
      description: 'Submitted for review; nobody has looked at it yet.',
      status: 'in-review',
      assignedHoursAgo: 72,
      dueInHours: 12,
      parentTaskId: null,
      attempt: 3,
      deliveredTo: ['app', 'telegram'],
    },
  ];
}

const tasks = new Map<number, MockTask>();
const seeded = new Set<number>();
const intervals = new Map<number, number>();

function stateFor(userId: number): MockTask[] {
  if (!seeded.has(userId)) {
    seeded.add(userId);
    for (const task of seedTasks(userId)) tasks.set(task.id, task);
  }
  return [...tasks.values()].filter((task) => task.userId === userId);
}

export function resetRemindersMock(): void {
  tasks.clear();
  seeded.clear();
  intervals.clear();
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

function intervalOf(projectId: number): number {
  return intervals.get(projectId) ?? DEFAULT_INTERVAL_MINUTES;
}

function toReminder(task: MockTask, audience: 'member' | 'manager'): ReminderResponse {
  const now = Date.now();
  const assigned = new Date(now - task.assignedHoursAgo * HOURS).toISOString();
  const template =
    audience === 'manager'
      ? MANAGER_CONTENT
      : (MEMBER_CONTENT[task.status] ?? MEMBER_CONTENT['to-do']!);
  return {
    user_id: task.userId,
    project_id: task.projectId,
    task_id: task.id,
    audience,
    content: template.replace('{title}', task.title),
    reason: audience === 'manager' ? 'Review pending' : 'Inactivity check-in',
    date: assigned,
    attempt: task.attempt,
    next_reminder_at: new Date(now + intervalOf(task.projectId) * 60_000).toISOString(),
    delivered_to: task.deliveredTo,
    task: {
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      assigned_time: assigned,
      due_date: new Date(now + task.dueInHours * HOURS).toISOString(),
    },
  };
}

/** One reminder per piece of work: a reworked parent hides behind its open rework task. */
function dropReworkedParents(rows: MockTask[]): MockTask[] {
  const parents = new Set(rows.map((task) => task.parentTaskId).filter(Boolean));
  return rows.filter((task) => !parents.has(task.id));
}

export function mockListReminders(
  userId: number,
  options: { projectId?: number; scope?: 'self' | 'team' } = {},
): Promise<ReminderResponse[]> {
  const audience = options.scope === 'team' ? 'manager' : 'member';
  const window = audience === 'manager' ? MANAGER_WINDOW : MEMBER_WINDOW;
  let rows = stateFor(userId).filter(
    (task) =>
      window.includes(task.status) &&
      (options.projectId === undefined || task.projectId === options.projectId),
  );
  if (audience === 'member') rows = dropReworkedParents(rows);
  return respond(rows.map((task) => toReminder(task, audience)));
}

export function mockRespondToReminder(
  userId: number,
  taskId: number,
  body: RespondInput,
): Promise<RespondResponse> {
  const task = tasks.get(taskId);
  if (!task) return Promise.reject(httpError(404, 'Task not found.'));
  if (MANAGER_WINDOW.includes(task.status)) {
    return Promise.reject(
      httpError(403, 'A review reminder is cleared by reviewing the task, not by answering here.'),
    );
  }
  if (task.userId !== userId) {
    return Promise.reject(httpError(403, 'This reminder is not yours to answer.'));
  }
  if (!MEMBER_WINDOW.includes(task.status)) {
    return Promise.reject(
      httpError(409, 'This task already moved on, possibly from the chat bot.'),
    );
  }

  if (body.response === 'Yes' && task.status === 'to-do') {
    // Confirming activity promotes the task, and the reminder leaves the pending list.
    task.status = 'on-going';
  }
  // A "No" is recorded for the managers and leaves the task where it is.
  return respond({ reminder: toReminder(task, 'member'), task_status: task.status });
}

export function mockReminderSettings(projectId: number): Promise<ReminderSettingsResponse> {
  return respond({
    interval_minutes: intervalOf(projectId),
    latest_reminder_time: null,
  });
}

export function mockUpdateReminderSettings(
  projectId: number,
  intervalMinutes: number,
): Promise<ReminderSettingsResponse> {
  if (
    !Number.isInteger(intervalMinutes) ||
    intervalMinutes < MIN_INTERVAL_MINUTES ||
    intervalMinutes > MAX_INTERVAL_MINUTES
  ) {
    return Promise.reject(
      httpError(
        422,
        `Reminder interval must be a whole number of minutes, at least ${MIN_INTERVAL_MINUTES}.`,
      ),
    );
  }
  intervals.set(projectId, intervalMinutes);
  return mockReminderSettings(projectId);
}
