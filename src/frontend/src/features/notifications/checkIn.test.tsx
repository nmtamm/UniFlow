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
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { AlertsButton } from './AlertsButton';
import { GestureMonitorCard } from './GestureMonitorCard';
import { useCheckInPrompt } from './useNotifications';

const HOUR = 60 * 60 * 1000;

function reminder(overrides: Partial<ReminderResponse> = {}): ReminderResponse {
  const now = Date.now();
  return {
    id: 1201,
    user_id: 7,
    project_id: 1,
    task_id: 104,
    content: 'No activity detected on "Review prototype" since it was assigned.',
    reason: 'Inactivity check-in',
    response: null,
    date: new Date(now).toISOString(),
    attempt: 1,
    next_reminder_at: null,
    snoozed_until: null,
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
 * Renders the pieces that carry a check-in, on the real HTTP client with the proactive API on,
 * so the test drives the same requests the app makes against the backend.
 */
function renderCheckIn(
  options: { role?: 'manager' | 'member'; memberId?: number; reminders?: ReminderResponse[] } = {},
) {
  const { role = 'member', memberId = 7, reminders = [reminder()] } = options;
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
  const response = (data: unknown) => Promise.resolve({ data });
  const get = vi.spyOn(axios, 'get').mockImplementation((url: string) => {
    const path = new URL(url).pathname;
    if (path === `/api/${memberId}/reminders`) return response(pending);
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
    const respondTo = path.match(/^\/api\/reminders\/(\d+)\/respond$/);
    if (respondTo) {
      const id = Number(respondTo[1]);
      const row = pending.find((item) => item.id === id)!;
      const answer = (body as { response: 'Yes' | 'No' }).response;
      if (answer === 'Yes') {
        pending = pending.filter((item) => item.id !== id);
        return response({
          reminder: { ...row, response: 'Yes' },
          task_status: 'on-going',
        });
      }
      // "No" is recorded and the scheduler re-sends the prompt.
      pending = pending.map((item) =>
        item.id === id ? { ...item, attempt: item.attempt + 1 } : item,
      );
      return response({ reminder: { ...row, response: 'No' }, task_status: 'to-do' });
    }
    const snooze = path.match(/^\/api\/reminders\/(\d+)\/snooze$/);
    if (snooze) {
      const id = Number(snooze[1]);
      const row = pending.find((item) => item.id === id)!;
      pending = pending.filter((item) => item.id !== id);
      return response({ ...row, snoozed_until: new Date(Date.now() + 30 * 60_000).toISOString() });
    }
    return Promise.reject(new Error(`Unexpected POST ${url}`));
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
  return { ...view, get, post, pendingNow: () => pending };
}

afterEach(() => vi.restoreAllMocks());

describe('inactivity check-in prompt (UC 2.13)', () => {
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
      expect.stringMatching(/\/api\/reminders\/1201\/respond$/),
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

  it('marks a re-sent reminder so the member can see it is not the first ask', async () => {
    renderCheckIn({ reminders: [reminder({ attempt: 3 })] });
    expect(await screen.findByText('Reminder 3×')).toBeVisible();
    expect(screen.getByText(/previous one went unanswered/)).toBeVisible();
  });

  it('snoozes without recording an answer', async () => {
    const { post } = renderCheckIn();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Snooze 30m' }));
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/reminders\/1201\/snooze$/),
      { minutes: 30 },
      expect.anything(),
    );
    expect(await screen.findByText(/Snoozed for 30 minutes/)).toBeVisible();
  });

  it('gives a manager a read-only preview of a member’s reminder', async () => {
    renderCheckIn({ role: 'manager', reminders: [reminder({ user_id: 8 })] });
    const user = userEvent.setup();
    // Someone else's reminder never interrupts the manager; they open the preview themselves.
    expect(screen.queryByText('Task activity check-in')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Preview check-in prompt' }));
    expect(await screen.findByRole('button', { name: 'Close preview' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Snooze 30m' })).toBeNull();
    expect(screen.getByText(/Preview of the prompt/)).toBeVisible();
  });

  it('stays quiet when no reminder is waiting', async () => {
    renderCheckIn({ reminders: [] });
    expect(await screen.findByText('No tasks are waiting for your check-in.')).toBeVisible();
    expect(screen.queryByText('Task activity check-in')).toBeNull();
  });

  it('counts a waiting reminder on the alerts badge', async () => {
    renderCheckIn();
    expect(await screen.findByLabelText('1 unread')).toBeVisible();
  });
});
