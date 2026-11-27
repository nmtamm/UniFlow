import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { AppProviders } from '@/app/providers/AppProviders';
import { ModalsProvider } from '@/app/providers/ModalsProvider';
import type { ReminderResponse } from '@/services/api/dto/reminder.dto';
import { useModalsStore } from '@/stores/modalsStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { AlertsButton } from './AlertsButton';
import { GestureMonitorCard } from './GestureMonitorCard';
import { resetCheckInPrompts, useCheckInPrompt } from './useNotifications';

const HOUR = 60 * 60 * 1000;

function reminder(overrides: Partial<ReminderResponse> = {}): ReminderResponse {
  const now = Date.now();
  return {
    user_id: 7,
    project_id: 1,
    task_id: 104,
    audience: 'member',
    content: 'No activity detected on "Review prototype" since it was assigned.',
    reason: 'Inactivity check-in',
    date: new Date(now).toISOString(),
    attempt: 1,
    next_reminder_at: new Date(now + 24 * HOUR).toISOString(),
    delivered_to: ['app', 'discord'],
    ...overrides,
    task: {
      id: 104,
      title: 'Review interactive prototype HTML draft',
      description: 'Walk through the clay-style prototype.',
      status: 'to-do',
      assigned_time: new Date(now - 2 * HOUR).toISOString(),
      due_date: new Date(now + 26 * HOUR).toISOString(),
      ...overrides.task,
    },
  };
}

/** The manager window: a task submitted for review that nobody has looked at. */
function reviewReminder(overrides: Partial<ReminderResponse> = {}): ReminderResponse {
  return reminder({
    audience: 'manager',
    task_id: 205,
    content:
      '"Validate the keyboard flow" has been waiting for your review since it was submitted.',
    reason: 'Review pending',
    delivered_to: ['app'],
    ...overrides,
    task: {
      id: 205,
      title: 'Validate the keyboard flow',
      description: 'Submitted for review.',
      status: 'in-review',
      assigned_time: new Date(Date.now() - 72 * HOUR).toISOString(),
      due_date: new Date(Date.now() + 12 * HOUR).toISOString(),
      ...overrides.task,
    },
  });
}

function Harness() {
  useCheckInPrompt();
  return (
    <>
      <AlertsButton />
      <GestureMonitorCard />
    </>
  );
}

/**
 * Renders the pieces that carry a reminder, on the real HTTP client with the proactive API on,
 * so the test drives the same requests the app makes against the backend.
 */
function renderCheckIn(
  options: {
    role?: 'manager' | 'member';
    memberId?: number;
    reminders?: ReminderResponse[];
    toReview?: ReminderResponse[];
  } = {},
) {
  const { role = 'member', memberId = 7, reminders = [reminder()], toReview = [] } = options;
  vi.stubEnv('VITE_PROACTIVE_API', 'true');
  useSessionStore.getState().setSession({
    role,
    token: 'check-in-test-session',
    member: {
      id: memberId,
      name: 'Alex',
      fullName: 'Alex Nguyen',
      initials: 'AN',
      avatarColor: '',
    },
  });
  useProjectScopeStore.getState().setScope(1);

  let pending = [...reminders];
  const reviewing = [...toReview];
  let interval = 1440;
  const response = (data: unknown) => Promise.resolve({ data });
  const get = vi.spyOn(axios, 'get').mockImplementation((url: string, config?: unknown) => {
    const path = new URL(url).pathname;
    const scope = (config as { params?: { scope?: string } } | undefined)?.params?.scope;
    if (path === `/api/${memberId}/reminders`) {
      return response(scope === 'team' ? reviewing : pending);
    }
    if (path === `/api/${memberId}/projects/1/reminder-settings`) {
      return response({ interval_minutes: interval, latest_reminder_time: null });
    }
    if (path === `/api/${memberId}/projects`)
      return response([{ id: 1, name: 'First Project', platform: 'Discord' }]);
    if (path === `/api/${memberId}/notifications`) return response([]);
    if (path.endsWith('/role')) return response(role);
    if (path.endsWith('/member-ids')) return response([7, 8]);
    if (path.endsWith('/members'))
      return response([
        { user_id: 7, username: 'Alex', fullname: 'Alex Nguyen' },
        { user_id: 8, username: 'Robin', fullname: 'Robin Tran' },
      ]);
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });

  const post = vi.spyOn(axios, 'post').mockImplementation((url: string, body) => {
    const path = new URL(url).pathname;
    const respondTo = path.match(/^\/api\/(\d+)\/reminders\/(\d+)\/respond$/);
    if (respondTo) {
      const taskId = Number(respondTo[2]);
      const row = pending.find((item) => item.task_id === taskId)!;
      const answer = (body as { response: 'Yes' | 'No' }).response;
      if (answer === 'Yes') {
        // A confirmed task leaves the to-do window.
        pending = pending.filter((item) => item.task_id !== taskId);
        return response({
          reminder: { ...row, task: { ...row.task, status: 'on-going' } },
          task_status: 'on-going',
        });
      }
      // "No" is recorded for the managers; the next sweep asks again.
      pending = pending.map((item) =>
        item.task_id === taskId ? { ...item, attempt: item.attempt + 1 } : item,
      );
      return response({ reminder: row, task_status: row.task.status });
    }
    return Promise.reject(new Error(`Unexpected POST ${url}`));
  });

  const patch = vi.spyOn(axios, 'patch').mockImplementation((url: string, body) => {
    const path = new URL(url).pathname;
    if (path === `/api/${memberId}/projects/1/reminder-settings`) {
      interval = (body as { interval_minutes: number }).interval_minutes;
      return response({ interval_minutes: interval, latest_reminder_time: null });
    }
    return Promise.reject(new Error(`Unexpected PATCH ${url}`));
  });

  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders queryClient={createQueryClient()}>
          <ModalsProvider>
            <Harness />
          </ModalsProvider>
        </AppProviders>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, get, post, patch, pendingNow: () => pending, intervalNow: () => interval };
}

afterEach(() => vi.restoreAllMocks());

describe('member reminder prompt (UC 2.13)', () => {
  it('opens by itself for the assignee and names the task and how long it has waited', async () => {
    renderCheckIn();
    expect(await screen.findByText('Task activity check-in')).toBeVisible();
    expect(screen.getByText('Review interactive prototype HTML draft')).toBeVisible();
    // The task card carries when it was assigned and where the reminder went.
    expect(
      screen.getByText(
        /Assigned 2 hours ago · no activity since · also sent through UniFlow and Discord/,
      ),
    ).toBeVisible();
    expect(screen.getByText('Are you working on this task?')).toBeVisible();
  });

  it('confirms activity, which promotes the task and reports it', async () => {
    const { post } = renderCheckIn();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Yes' }));
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/reminders\/104\/respond$/),
      { response: 'Yes', note: null },
      expect.anything(),
    );
    expect(await screen.findByText(/moved to On going/)).toBeVisible();
    await waitFor(() => expect(screen.queryByText('Task activity check-in')).toBeNull());
  });

  it('records a blocked member as "No" and keeps the reminder for the next send', async () => {
    const { post, pendingNow } = renderCheckIn();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'No' }));
    expect(post).toHaveBeenCalledWith(
      expect.anything(),
      { response: 'No', note: null },
      expect.anything(),
    );
    expect(await screen.findByText(/recorded as blocked/)).toBeVisible();
    await waitFor(() => expect(pendingNow()[0].attempt).toBe(2));
  });

  it('is also sent while the task is on-going or sent back for rework', async () => {
    renderCheckIn({
      reminders: [
        reminder({
          content: '"Finalize the API contract" was sent back for rework.',
          task: { ...reminder().task, status: 'rework_requested' },
        }),
      ],
    });
    expect(await screen.findByText('Task activity check-in')).toBeVisible();
    expect(screen.getByText(/sent back for rework/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Yes' })).toBeVisible();
  });

  it('tells the member when the reminder comes back instead of offering a snooze', async () => {
    renderCheckIn();
    expect(await screen.findByText(/comes back/)).toBeVisible();
    expect(screen.getByText(/in about 1 day/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Snooze/ })).toBeNull();
  });

  it('marks a re-sent reminder so the member can see it is not the first ask', async () => {
    renderCheckIn({ reminders: [reminder({ attempt: 3 })] });
    expect(await screen.findByText('Reminder 3×')).toBeVisible();
    expect(screen.getByText(/previous one went unanswered/)).toBeVisible();
  });

  it('stays quiet when no reminder is waiting', async () => {
    renderCheckIn({ reminders: [] });
    expect(await screen.findByText('No tasks are waiting for your check-in.')).toBeVisible();
    expect(screen.queryByText('Task activity check-in')).toBeNull();
  });

  it('prompts again after a reload, but not while the app stays loaded', async () => {
    const first = renderCheckIn();
    expect(await screen.findByText('Task activity check-in')).toBeVisible();

    // Dismissed, then the person moves around the app: no second interruption.
    useModalsStore.getState().closeModal();
    first.unmount();
    const second = renderCheckIn();
    expect(await screen.findByText(/awaits your confirmation/)).toBeVisible();
    expect(screen.queryByText('Task activity check-in')).toBeNull();

    // A reload drops that memory, and the still-unanswered reminder speaks up again.
    useModalsStore.getState().closeModal();
    second.unmount();
    resetCheckInPrompts();
    renderCheckIn();
    expect(await screen.findByText('Task activity check-in')).toBeVisible();
  });

  it('counts a waiting reminder on the alerts badge', async () => {
    renderCheckIn();
    expect(await screen.findByLabelText('1 unread')).toBeVisible();
  });
});

describe('manager review reminder (UC 2.13)', () => {
  it('reminds the manager about a task waiting for review, with no Yes/No', async () => {
    renderCheckIn({ role: 'manager', reminders: [], toReview: [reviewReminder()] });
    const user = userEvent.setup();
    // A review reminder never interrupts: the manager opens it themselves.
    expect(screen.queryByText('Task waiting for your review')).toBeNull();
    expect(await screen.findByText(/has been waiting for your review/)).toBeVisible();

    await user.click(await screen.findByRole('button', { name: 'Open review reminder' }));
    expect(await screen.findByText('Task waiting for your review')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Review task' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'No' })).toBeNull();
  });

  it('still asks the manager about their own assigned task', async () => {
    renderCheckIn({ role: 'manager', reminders: [reminder()], toReview: [reviewReminder()] });
    expect(await screen.findByText('Task activity check-in')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Yes' })).toBeVisible();
  });

  it('lets the manager set a minute-accurate cadence, no lower than 30 minutes', async () => {
    const { patch, intervalNow } = renderCheckIn({
      role: 'manager',
      reminders: [],
      toReview: [reviewReminder()],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reminder cadence' }));

    const input = await screen.findByLabelText('Time between two reminders');
    expect(input).toHaveValue(1440);
    expect(screen.getByText(/1440 minutes · 1 day \(the default\)/)).toBeVisible();

    await user.clear(input);
    await user.type(input, '29');
    expect(await screen.findByText(/between 30 and 43200/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save cadence' })).toBeDisabled();

    await user.clear(input);
    await user.type(input, '91');
    expect(await screen.findByText('91 minutes · 1 hour 31 min')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save cadence' }));
    await waitFor(() => expect(intervalNow()).toBe(91));
    expect(patch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/reminder-settings$/),
      { interval_minutes: 91 },
      expect.anything(),
    );
  });

  it('says so when nothing is waiting on the manager at all', async () => {
    renderCheckIn({ role: 'manager', reminders: [], toReview: [] });
    expect(
      await screen.findByText('Nothing is waiting on you: no unconfirmed task, no task to review.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'No reminders waiting' })).toBeDisabled();
  });
});
