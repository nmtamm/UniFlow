import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderResponse } from './dto/reminder.dto';
import { cadenceLabel, timeAgo, toPendingCheckIn } from './dto/reminder.dto';
import {
  getReminderSettings,
  isCheckInConflict,
  listPendingCheckIns,
  proactiveApiEnabled,
  reminderError,
  respondToCheckIn,
  updateReminderSettings,
} from './reminders';

const REMINDER: ReminderResponse = {
  user_id: 7,
  project_id: 1,
  task_id: 104,
  audience: 'member',
  content: 'No activity detected on "Review prototype" since it was assigned.',
  reason: 'Inactivity check-in',
  date: '2026-11-23T09:00:00Z',
  attempt: 2,
  next_reminder_at: '2026-11-24T09:00:00Z',
  delivered_to: ['app', 'discord'],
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
  it('is off unless the flag is exactly "true"', () => {
    vi.stubEnv('VITE_PROACTIVE_API', 'false');
    expect(proactiveApiEnabled()).toBe(false);
    vi.stubEnv('VITE_PROACTIVE_API', 'true');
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
      attempt: 2,
      isResent: true,
      nextReminderAt: '2026-11-24T09:00:00Z',
      deliveredTo: ['app', 'discord'],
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

  it('treats the first attempt as not resent', () => {
    expect(toPendingCheckIn({ ...REMINDER, attempt: 1 }).isResent).toBe(false);
  });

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

describe('respondToCheckIn', () => {
  useRealApi();

  it('sends "Yes" for a member who confirms, and reports the promoted status', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      data: {
        reminder: { ...REMINDER, task: { ...REMINDER.task, status: 'on-going' } },
        task_status: 'on-going',
      },
    });
    const result = await respondToCheckIn(7, 104, 'working');
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/reminders\/104\/respond$/),
      { response: 'Yes', note: null },
      expect.anything(),
    );
    expect(result.taskStatus).toBe('on-going');
    expect(result.checkIn.task.status).toBe('on-going');
  });

  it('sends "No" with the member’s note when they are blocked', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValue({ data: { reminder: REMINDER, task_status: 'to-do' } });
    await respondToCheckIn(7, 104, 'blocked', '  waiting on design  ');
    expect(post).toHaveBeenCalledWith(
      expect.anything(),
      { response: 'No', note: 'waiting on design' },
      expect.anything(),
    );
  });
});

describe('reminder settings', () => {
  useRealApi();

  it('reads the project cadence', async () => {
    const get = vi
      .spyOn(axios, 'get')
      .mockResolvedValue({ data: { interval_minutes: 1440, latest_reminder_time: null } });
    const settings = await getReminderSettings(7, 1);
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/reminder-settings$/),
      expect.anything(),
    );
    expect(settings).toEqual({ intervalMinutes: 1440, latestReminderTime: null });
  });

  it('patches a minute-accurate cadence', async () => {
    const patch = vi
      .spyOn(axios, 'patch')
      .mockResolvedValue({ data: { interval_minutes: 91, latest_reminder_time: null } });
    const settings = await updateReminderSettings(7, 1, 91);
    expect(patch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/reminder-settings$/),
      { interval_minutes: 91 },
      expect.anything(),
    );
    expect(settings.intervalMinutes).toBe(91);
  });
});

describe('errors', () => {
  useRealApi();

  it('recognises a task that already moved on', async () => {
    const conflict = httpError(409, 'This task already moved on.');
    vi.spyOn(axios, 'post').mockRejectedValue(conflict);
    await expect(respondToCheckIn(7, 104, 'working')).rejects.toBe(conflict);
    expect(isCheckInConflict(conflict)).toBe(true);
    expect(reminderError(conflict, 'fallback')).toBe('This task already moved on.');
  });

  it('falls back when the backend sends no readable detail', () => {
    expect(isCheckInConflict(httpError(500))).toBe(false);
    expect(reminderError(httpError(500), 'Could not record your answer.')).toBe(
      'Could not record your answer.',
    );
    expect(reminderError(new Error('offline'), 'fallback')).toBe('offline');
  });
});

describe('with the flag off', () => {
  // Pinned, so a developer's .env.local with VITE_PROACTIVE_API=true cannot flip these.
  beforeEach(() => vi.stubEnv('VITE_PROACTIVE_API', 'false'));

  it('serves in-memory reminders and never touches the network', async () => {
    const get = vi.spyOn(axios, 'get');
    const post = vi.spyOn(axios, 'post');
    const mine = await listPendingCheckIns(7);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((item) => item.memberId === 7)).toBe(true);
    expect(mine.every((item) => item.audience === 'member')).toBe(true);

    const toDo = mine.find((item) => item.task.status === 'to-do')!;
    const { taskStatus } = await respondToCheckIn(7, toDo.taskId, 'working');
    expect(taskStatus).toBe('on-going');
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('reminds about the three member statuses and leaves in-review to the manager', async () => {
    const mine = await listPendingCheckIns(7);
    const statuses = new Set(mine.map((item) => item.task.status));
    expect(statuses.has('in-review')).toBe(false);
    expect(statuses.has('to-do')).toBe(true);
    expect(statuses.has('on-going')).toBe(true);

    const toReview = await listPendingCheckIns(7, { scope: 'team' });
    expect(toReview.every((item) => item.task.status === 'in-review')).toBe(true);
    expect(toReview.every((item) => item.audience === 'manager')).toBe(true);
    // The queue holds teammates' work as well as the reviewer's own submitted task.
    expect(toReview.some((item) => item.memberId !== 7)).toBe(true);
    expect(toReview.some((item) => item.memberId === 7)).toBe(true);
  });

  it('seeds a re-sent prompt so the "Reminder N×" badge can be seen', async () => {
    const mine = await listPendingCheckIns(7);
    expect(mine.some((item) => item.attempt === 1 && !item.isResent)).toBe(true);
    expect(mine.some((item) => item.attempt > 1 && item.isResent)).toBe(true);
    expect(mine.some((item) => item.deliveredTo.length === 3)).toBe(true);
  });

  it('hides a reworked parent behind its open rework task', async () => {
    const mine = await listPendingCheckIns(7);
    expect(mine.some((item) => item.task.title.startsWith('Rework task from'))).toBe(true);
    expect(mine.some((item) => item.task.title === 'Finalize the API contract')).toBe(false);
  });

  it('keeps the task where it is after a "No"', async () => {
    const [first] = await listPendingCheckIns(7);
    const { taskStatus } = await respondToCheckIn(7, first.taskId, 'blocked', 'waiting on design');
    expect(taskStatus).toBe(first.task.status);
    const again = await listPendingCheckIns(7);
    expect(again.some((item) => item.taskId === first.taskId)).toBe(true);
  });

  it('refuses to answer a review reminder', async () => {
    const [review] = await listPendingCheckIns(7, { scope: 'team' });
    const error = await respondToCheckIn(7, review.taskId, 'working').catch((e) => e);
    expect(axios.isAxiosError(error) && error.response?.status).toBe(403);
  });

  it('refuses to answer somebody else’s reminder', async () => {
    const [mine] = await listPendingCheckIns(7);
    const error = await respondToCheckIn(8, mine.taskId, 'working').catch((e) => e);
    expect(axios.isAxiosError(error) && error.response?.status).toBe(403);
  });

  it('keeps the cadence per project, with a 30-minute floor', async () => {
    // The demo gives project 1 the 1-day default and project 2 a 90-minute cadence, so
    // the prompt and the dialog can be seen reading different values.
    expect((await getReminderSettings(7, 1)).intervalMinutes).toBe(1440);
    expect((await getReminderSettings(7, 2)).intervalMinutes).toBe(90);
    expect((await updateReminderSettings(7, 1, 45)).intervalMinutes).toBe(45);
    expect((await getReminderSettings(7, 1)).intervalMinutes).toBe(45);
    expect((await getReminderSettings(7, 2)).intervalMinutes).toBe(90);

    const tooSoon = await updateReminderSettings(7, 1, 29).catch((e) => e);
    expect(axios.isAxiosError(tooSoon) && tooSoon.response?.status).toBe(422);
  });
});
