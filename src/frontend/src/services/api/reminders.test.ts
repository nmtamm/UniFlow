import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderResponse } from './dto/reminder.dto';
import { timeAgo, toPendingCheckIn } from './dto/reminder.dto';
import {
  isCheckInConflict,
  listPendingCheckIns,
  proactiveApiEnabled,
  reminderError,
  respondToCheckIn,
  snoozeCheckIn,
} from './reminders';

const REMINDER: ReminderResponse = {
  id: 1201,
  user_id: 7,
  project_id: 1,
  task_id: 104,
  content: 'No activity detected on "Review prototype" since it was assigned.',
  reason: 'Inactivity check-in',
  response: null,
  date: '2026-11-23T09:00:00Z',
  attempt: 2,
  next_reminder_at: '2026-11-23T11:00:00Z',
  snoozed_until: null,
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
      reminderId: 1201,
      memberId: 7,
      attempt: 2,
      isResent: true,
      nextReminderAt: '2026-11-23T11:00:00Z',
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

describe('listPendingCheckIns', () => {
  useRealApi();

  it('asks for the signed-in member’s own reminders in the current project', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: [REMINDER] });
    const [checkIn] = await listPendingCheckIns(7, { projectId: 1, scope: 'self' });
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/reminders$/),
      expect.objectContaining({ params: { project_id: 1, scope: 'self' } }),
    );
    expect(checkIn.reminderId).toBe(1201);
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
        reminder: { ...REMINDER, response: 'Yes', task: { ...REMINDER.task, status: 'on-going' } },
        task_status: 'on-going',
      },
    });
    const result = await respondToCheckIn(1201, 'working');
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/reminders\/1201\/respond$/),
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
    await respondToCheckIn(1201, 'blocked', '  waiting on design  ');
    expect(post).toHaveBeenCalledWith(
      expect.anything(),
      { response: 'No', note: 'waiting on design' },
      expect.anything(),
    );
  });

  it('refuses to post a snooze as an answer', async () => {
    const post = vi.spyOn(axios, 'post');
    // @ts-expect-error 'snooze' is excluded by the signature; guard the runtime too.
    await expect(respondToCheckIn(1201, 'snooze')).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('snoozeCheckIn', () => {
  useRealApi();

  it('posts the default 30 minutes and records no answer', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: REMINDER });
    await snoozeCheckIn(1201);
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/reminders\/1201\/snooze$/),
      { minutes: 30 },
      expect.anything(),
    );
  });
});

describe('errors', () => {
  useRealApi();

  it('recognises a reminder answered somewhere else', async () => {
    const conflict = httpError(409, 'This reminder was already answered.');
    vi.spyOn(axios, 'post').mockRejectedValue(conflict);
    await expect(respondToCheckIn(1201, 'working')).rejects.toBe(conflict);
    expect(isCheckInConflict(conflict)).toBe(true);
    expect(reminderError(conflict, 'fallback')).toBe('This reminder was already answered.');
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

  it('serves the in-memory reminder and never touches the network', async () => {
    const get = vi.spyOn(axios, 'get');
    const post = vi.spyOn(axios, 'post');
    const [checkIn] = await listPendingCheckIns(7);
    expect(checkIn.memberId).toBe(7);
    expect(checkIn.attempt).toBe(1);

    const { taskStatus } = await respondToCheckIn(checkIn.reminderId, 'working');
    expect(taskStatus).toBe('on-going');
    await expect(listPendingCheckIns(7)).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('re-sends the prompt after a "No", as the scheduler would', async () => {
    const [first] = await listPendingCheckIns(7);
    await respondToCheckIn(first.reminderId, 'blocked', 'waiting on design');
    const [again] = await listPendingCheckIns(7);
    expect(again.attempt).toBe(2);
    expect(again.isResent).toBe(true);
  });

  it('hides a snoozed reminder until its window passes', async () => {
    const [first] = await listPendingCheckIns(7);
    await snoozeCheckIn(first.reminderId);
    await expect(listPendingCheckIns(7)).resolves.toEqual([]);
  });

  it('rejects a second answer to the same reminder with a conflict', async () => {
    const [first] = await listPendingCheckIns(7);
    await respondToCheckIn(first.reminderId, 'working');
    const error = await respondToCheckIn(first.reminderId, 'working').catch((e) => e);
    expect(isCheckInConflict(error)).toBe(true);
  });
});
