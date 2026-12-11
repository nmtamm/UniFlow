import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mockListReminders,
  mockReminderSettings,
  mockRespondToReminder,
  mockUpdateReminderSettings,
} from './reminders.mock';
import type { ReminderResponse } from './dto/reminder.dto';
import { cadenceLabel, timeAgo, toPendingCheckIn } from './dto/reminder.dto';
import {
  listPendingCheckIns,
  markRemindersRead,
  proactiveApiEnabled,
  reminderError,
} from './reminders';

const REMINDER: ReminderResponse = {
  user_id: 7,
  project_id: 1,
  task_id: 104,
  audience: 'member',
  content: 'No activity detected on "Review prototype" since it was assigned.',
  // reason: 'Inactivity check-in',
  date: '2026-11-23T09:00:00Z',
  // attempt: 2,
  // next_reminder_at: '2026-11-24T09:00:00Z',
  // delivered_to: ['app', 'discord'],
  task: {
    id: 104,
    title: 'Review prototype',
    description: 'Check the HTML draft.',
    status: 'to-do',
    assigned_time: '2026-11-23T07:00:00Z',
    due_date: '2026-11-25T17:00:00+07:00',
  },
};

function httpError(status: number, detail?: string) {
  const error = new AxiosError('Request failed');
  error.response = {
    status,
    statusText: '',
    data: detail === undefined ? undefined : { detail },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  } as never;
  return error;
}

afterEach(() => vi.restoreAllMocks());

/** These cases exercise the HTTP client, so they need the real API switched on. */
function useRealApi() {
  beforeEach(() => vi.stubEnv('VITE_PROACTIVE_API', 'true'));
}

describe('proactiveApiEnabled', () => {
  it('is always enabled', () => {
    expect(proactiveApiEnabled()).toBe(true);
  });
});

describe('toPendingCheckIn', () => {
  it('maps the contract payload onto the shape the prompt renders', () => {
    const checkIn = toPendingCheckIn(REMINDER);
    expect(checkIn).toMatchObject({
      taskId: 104,
      memberId: 7,
      audience: 'member',
      content: REMINDER.content,
    });
    expect(checkIn.task).toMatchObject({
      id: 104,
      title: 'Review prototype',
      projectId: 1,
      status: 'to-do',
    });
    expect(checkIn.dueLabel).toContain('2026-11-25');
  });

  it('keys a reminder by its task, since a reminder has no id of its own', () => {
    expect(toPendingCheckIn(REMINDER).taskId).toBe(REMINDER.task.id);
  });

  // it('treats the first attempt as not resent', () => {
  //   expect(toPendingCheckIn({ ...REMINDER, attempt: 1 }).isResent).toBe(false);
  // });

  it('humanizes how long ago the task was assigned', () => {
    const now = Date.parse('2026-11-23T09:00:00Z');
    expect(timeAgo('2026-11-23T08:59:30Z', now)).toBe('just now');
    expect(timeAgo('2026-11-23T08:00:00Z', now)).toBe('1 hour ago');
    expect(timeAgo('2026-11-23T07:00:00Z', now)).toBe('2 hours ago');
    expect(timeAgo('2026-11-21T09:00:00Z', now)).toBe('2 days ago');
    expect(timeAgo(null, now)).toBe('a while ago');
  });
});

describe('cadenceLabel', () => {
  it('reads a minute count back in days, hours and minutes', () => {
    expect(cadenceLabel(1440)).toBe('1440 minutes · 1 day');
    expect(cadenceLabel(90)).toBe('90 minutes · 1 hour 30 min');
    expect(cadenceLabel(30)).toBe('30 minutes · 30 min');
    expect(cadenceLabel(2880)).toBe('2880 minutes · 2 days');
  });
});

describe('listPendingCheckIns', () => {
  useRealApi();

  it('asks for the signed-in member’s own reminders in the current project', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: [REMINDER] });
    const [checkIn] = await listPendingCheckIns(7, { projectId: 1, scope: 'self' });
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/reminders$/),
      expect.objectContaining({ params: { project_id: 1, scope: 'self' } }),
    );
    expect(checkIn.taskId).toBe(104);
  });

  it('omits the project filter in the all-projects view', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });
    await listPendingCheckIns(7, { scope: 'team' });
    expect(get).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ params: { scope: 'team' } }),
    );
  });

  it('survives a backend that answers with something other than a list', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: null });
    await expect(listPendingCheckIns(7)).resolves.toEqual([]);
  });
});

describe('markRemindersRead', () => {
  it('marks reminders read for the signed-in user and project', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ status: 204 });
    await markRemindersRead(7, 1);
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/reminders\/read$/),
      undefined,
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });
});

describe('errors', () => {
  useRealApi();

  it('recognises a task that already moved on', async () => {
    const conflict = httpError(409, 'This task already moved on.');
    vi.spyOn(axios, 'post').mockRejectedValue(conflict);
    await expect(markRemindersRead(7, 1)).rejects.toBe(conflict);
    expect(reminderError(conflict, 'fallback')).toBe('This task already moved on.');
  });

  it('falls back when the backend sends no readable detail', () => {
    expect(reminderError(httpError(500), 'Could not record your answer.')).toBe(
      'Could not record your answer.',
    );
    expect(reminderError(new Error('offline'), 'fallback')).toBe('offline');
  });
});

describe('in-memory reminder fixtures', () => {
  it('serves in-memory reminders and never touches the network', async () => {
    const get = vi.spyOn(axios, 'get');
    const post = vi.spyOn(axios, 'post');
    const mine = await mockListReminders(7);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((item) => item.user_id === 7)).toBe(true);
    expect(mine.every((item) => item.audience === 'member')).toBe(true);

    const toDo = mine.find((item) => item.task.status === 'to-do')!;
    const { task_status: taskStatus } = await mockRespondToReminder(7, toDo.task_id, { response: 'Yes' });
    expect(taskStatus).toBe('on-going');
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('reminds about member statuses and leaves in-review to the manager', async () => {
    const mine = await mockListReminders(7);
    const statuses = new Set(mine.map((item) => item.task.status));
    expect(statuses.has('in-review')).toBe(false);
    expect(statuses.has('to-do')).toBe(true);
    expect(statuses.has('on-going')).toBe(true);

    const toReview = await mockListReminders(7, { scope: 'team' });
    expect(toReview.every((item) => item.task.status === 'in-review')).toBe(true);
    expect(toReview.every((item) => item.audience === 'manager')).toBe(true);
    // The queue holds teammates' work as well as the reviewer's own submitted task.
    expect(toReview.some((item) => item.user_id !== 7)).toBe(true);
    expect(toReview.some((item) => item.user_id === 7)).toBe(true);
  });

  // it('seeds a re-sent prompt so the "Reminder N×" badge can be seen', async () => {
  //   const mine = await mockListReminders(7);
  //   expect(mine.some((item) => item.attempt === 1 && !item.isResent)).toBe(true);
  //   expect(mine.some((item) => item.attempt > 1 && item.isResent)).toBe(true);
  //   expect(mine.some((item) => item.deliveredTo.length === 3)).toBe(true);
  // });

  it('hides a reworked parent behind its open rework task', async () => {
    const mine = await mockListReminders(7);
    expect(mine.some((item) => item.task.title.startsWith('Rework task from'))).toBe(true);
    expect(mine.some((item) => item.task.title === 'Finalize the API contract')).toBe(false);
  });

  it('keeps the task where it is after a "No"', async () => {
    const [first] = await mockListReminders(7);
    const { task_status: taskStatus } = await mockRespondToReminder(7, first.task_id, { response: 'No', note: 'waiting on design' });
    expect(taskStatus).toBe(first.task.status);
    const again = await mockListReminders(7);
    expect(again.some((item) => item.task_id === first.task_id)).toBe(true);
  });

  it('refuses to answer a review reminder', async () => {
    const [review] = await mockListReminders(7, { scope: 'team' });
    const error = await mockRespondToReminder(7, review.task_id, { response: 'Yes' }).catch((e) => e);
    expect(axios.isAxiosError(error) && error.response?.status).toBe(403);
  });

  it('refuses to answer somebody else’s reminder', async () => {
    const [mine] = await mockListReminders(7);
    const error = await mockRespondToReminder(8, mine.task_id, { response: 'Yes' }).catch((e) => e);
    expect(axios.isAxiosError(error) && error.response?.status).toBe(403);
  });

  it('keeps the cadence per project, with a 30-minute floor', async () => {
    // The demo gives project 1 the 1-day default and project 2 a 90-minute cadence, so
    // the prompt and the dialog can be seen reading different values.
    expect((await mockReminderSettings(1)).interval_minutes).toBe(1440);
    expect((await mockReminderSettings(2)).interval_minutes).toBe(90);
    expect((await mockUpdateReminderSettings(1, 45)).interval_minutes).toBe(45);
    expect((await mockReminderSettings(1)).interval_minutes).toBe(45);
    expect((await mockReminderSettings(2)).interval_minutes).toBe(90);

    const tooSoon = await mockUpdateReminderSettings(1, 29).catch((e) => e);
    expect(axios.isAxiosError(tooSoon) && tooSoon.response?.status).toBe(422);
  });
});
