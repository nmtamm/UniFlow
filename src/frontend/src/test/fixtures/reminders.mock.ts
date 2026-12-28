// Stands in for the proactive-notification backend until the reminder sweep is connected.
// It answers the exact shape of
// prepared_docs/api-contract/proactive-notification-api-contract.md, including its error
// statuses, so the screen exercises the real client and no UI changes when
// Used only in unit tests.
//
// What it seeds, per signed-in account and per project in scope:
//
//   member window (yours)                   manager window (waiting for your review)
//   --------------------------------------  ----------------------------------------
//   to-do, first prompt, app + Discord      in-review, teammate's, 3rd prompt
//   to-do, 4th prompt, all three channels   in-review, teammate's, first prompt
//   on-going, 2nd prompt                    in-review, yours (so it is in both lists)
//   in-review parent + its rework
//     task -> only the rework task is
//     reminded about
//   in-review, yours -> NOT in this window
//
// The cadence differs per project (project 1 keeps the 1-day default, project 2 is 90
// minutes, anything else 240) so the prompt and the settings dialog read different values.
import { AxiosError, AxiosHeaders } from 'axios';
import type { ReminderChannel, TaskStatus } from '@/types';
import { respond } from '@/services/api/client';
import type {
  ReminderResponse,
  ReminderSettingsResponse,
} from '@/services/api/dto/reminder.dto';

interface MockReminderResponse extends ReminderResponse {
  reason: string;
  attempt: number;
  delivered_to: ReminderChannel[];
}

const HOURS = 60 * 60 * 1000;
const DEFAULT_INTERVAL_MINUTES = 1440;
const MIN_INTERVAL_MINUTES = 30;
const MAX_INTERVAL_MINUTES = 43200;

/** Cadence per project, to show the dialog and the prompt reading different values. */
const DEMO_INTERVALS: Record<number, number> = { 1: DEFAULT_INTERVAL_MINUTES, 2: 90 };
const FALLBACK_INTERVAL = 240;

/** Stand-in assignees for the review queue, so it is not all your own work. */
const TEAMMATE_IDS = [9101, 9102];

/** The two reminder windows, mirroring the service. Neither looks at the due date. */
const MEMBER_WINDOW: TaskStatus[] = ['to-do', 'on-going'];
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
  deliveredTo: ReminderChannel[];
}

const MEMBER_CONTENT: Partial<Record<TaskStatus, string>> = {
  'to-do':
    'No activity detected on "{title}" since it was assigned. Confirm if you are working on it.',
  'on-going': '"{title}" is still in progress. Submit it for review once it is ready.',
};
const MANAGER_CONTENT = '"{title}" has been waiting for your review since it was submitted.';

/** The tasks assigned to the signed-in account, one per case worth seeing. */
function seedMemberTasks(userId: number, projectId: number): MockTask[] {
  const base = userId * 100 + projectId * 10;
  const parentId = base + 4;
  const own = { userId, projectId, parentTaskId: null, attempt: 1 };
  return [
    {
      ...own,
      id: base + 1,
      title: 'Review interactive prototype HTML draft',
      description:
        'Walk through the clay-style prototype, note the screens that drift from the design system, and leave comments for the UI team.',
      status: 'to-do',
      assignedHoursAgo: 26,
      dueInHours: 26,
      deliveredTo: ['app', 'discord'],
    },
    {
      ...own,
      id: base + 2,
      title: 'Write the migration note for the dropped Reminder table',
      description: 'One paragraph for the team: what replaced it and what the sweep must write.',
      status: 'to-do',
      assignedHoursAgo: 120,
      dueInHours: 4,
      attempt: 4,
      deliveredTo: ['app', 'discord', 'telegram'],
    },
    {
      ...own,
      id: base + 3,
      title: 'Wire the reminder cadence dialog',
      description: 'Minute-accurate input with a 30-minute floor, defaulting to one day.',
      status: 'on-going',
      assignedHoursAgo: 50,
      dueInHours: 70,
      attempt: 2,
      deliveredTo: ['app'],
    },
    {
      ...own,
      id: parentId,
      title: 'Finalize the API contract',
      description: 'Sent back for rework by the manager.',
      status: 'in-review',
      assignedHoursAgo: 96,
      dueInHours: 20,
      deliveredTo: ['app'],
    },
    {
      ...own,
      id: base + 5,
      title: 'Rework task from task Finalize the API contract',
      description: 'Add the 409 payload example and re-check the upload rule.',
      status: 'to-do',
      assignedHoursAgo: 8,
      dueInHours: 40,
      parentTaskId: parentId,
      deliveredTo: ['app'],
    },
    {
      ...own,
      id: base + 6,
      title: 'Split the board into one column per status',
      description: 'Submitted for review together with the Rework column.',
      status: 'in-review',
      assignedHoursAgo: 60,
      dueInHours: 30,
      attempt: 2,
      deliveredTo: ['app'],
    },
  ];
}

/** Teammates' tasks waiting for a review, seeded once per project. */
function seedProjectTasks(projectId: number): MockTask[] {
  return [
    {
      id: projectId * 10 + 1,
      userId: TEAMMATE_IDS[0],
      projectId,
      title: 'Validate the keyboard flow',
      description: 'Submitted three days ago; nobody has looked at it yet.',
      status: 'in-review',
      assignedHoursAgo: 72,
      dueInHours: 12,
      parentTaskId: null,
      attempt: 3,
      deliveredTo: ['app', 'telegram'],
    },
    {
      id: projectId * 10 + 2,
      userId: TEAMMATE_IDS[1],
      projectId,
      title: 'Seed the demo reminders per window',
      description: "Fresh out of the member's hands, so this is the first review prompt.",
      status: 'in-review',
      assignedHoursAgo: 18,
      dueInHours: 50,
      parentTaskId: null,
      attempt: 1,
      deliveredTo: ['app'],
    },
  ];
}

const tasks = new Map<number, MockTask>();
const seededMembers = new Set<string>();
const seededProjects = new Set<number>();
const intervals = new Map<number, number>();

/** Seeds whatever the requested scope needs and returns every task in it. */
function stateFor(userId: number, projectId: number | undefined): MockTask[] {
  const scope = projectId === undefined ? [1] : [projectId];
  for (const id of scope) {
    const key = `${userId}:${id}`;
    if (!seededMembers.has(key)) {
      seededMembers.add(key);
      for (const task of seedMemberTasks(userId, id)) tasks.set(task.id, task);
    }
    if (!seededProjects.has(id)) {
      seededProjects.add(id);
      for (const task of seedProjectTasks(id)) tasks.set(task.id, task);
    }
  }
  return [...tasks.values()].filter((task) => scope.includes(task.projectId));
}

export function resetRemindersMock(): void {
  tasks.clear();
  seededMembers.clear();
  seededProjects.clear();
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
  return intervals.get(projectId) ?? DEMO_INTERVALS[projectId] ?? FALLBACK_INTERVAL;
}

function toReminder(task: MockTask, audience: 'member' | 'manager'): MockReminderResponse {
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
    // next_reminder_at: new Date(now + intervalOf(task.projectId) * 60_000).toISOString(),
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
  // The member window is about your own tasks; the manager window is about the project's,
  // whoever they are assigned to.
  let rows = stateFor(userId, options.projectId).filter(
    (task) => window.includes(task.status) && (audience === 'manager' || task.userId === userId),
  );
  if (audience === 'member') rows = dropReworkedParents(rows);
  return respond(rows.map((task) => toReminder(task, audience)));
}

export function mockRespondToReminder(
  userId: number,
  taskId: number,
  body: { response: 'Yes' | 'No'; note?: string },
): Promise<{ reminder: MockReminderResponse; task_status: TaskStatus }> {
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
  } else if (body.response === 'No') {
    // A "No" is recorded for the managers; the next sweep asks again.
    task.attempt += 1;
  }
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
