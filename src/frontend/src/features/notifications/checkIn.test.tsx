import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { AppProviders } from '@/app/providers/AppProviders';
import { ModalsProvider } from '@/app/providers/ModalsProvider';
import { api, queryKeys } from '@/services/api';
import type { ReminderResponse } from '@/services/api/dto/reminder.dto';
import { useModalsStore } from '@/stores/modalsStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { AlertsButton } from './AlertsButton';
import { GestureMonitorCard } from './GestureMonitorCard';
import { useCheckInPrompt } from './useNotifications';

const HOUR = 60 * 60 * 1000;

function reminder(overrides: Partial<ReminderResponse> = {}): ReminderResponse {
  const now = Date.now();
  return {
    user_id: 7,
    project_id: 1,
    task_id: 104,
    audience: 'member',
    content: 'No activity detected on "Review prototype" since it was assigned.',
    // reason: 'Inactivity check-in',
    date: new Date(now).toISOString(),
    // attempt: 1,
    // next_reminder_at: new Date(now + 24 * HOUR).toISOString(),
    // delivered_to: ['app', 'discord'],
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
    // reason: 'Review pending',
    // delivered_to: ['app'],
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
  let reviewing = [...toReview];
  const response = (data: unknown) => Promise.resolve({ data });
  const get = vi.spyOn(axios, 'get').mockImplementation((url: string, config?: unknown) => {
    const path = new URL(url).pathname;
    const scope = (config as { params?: { scope?: string } } | undefined)?.params?.scope;
    if (path === `/api/${memberId}/reminders`) {
      return response(scope === 'team' ? reviewing : pending);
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

  const post = vi.spyOn(axios, 'post').mockImplementation((url: string) => {
    const path = new URL(url).pathname;
    if (path === `/api/${memberId}/projects/1/reminders/read`) {
      pending = [];
      reviewing = [];
      return response({ success: true });
    }
    return Promise.reject(new Error(`Unexpected POST ${url}`));
  });

  const patch = vi.spyOn(axios, 'patch').mockImplementation((url: string) =>
    Promise.reject(new Error(`Unexpected PATCH ${url}`)),
  );

  const queryClient = createQueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders queryClient={queryClient}>
          <ModalsProvider>
            <Harness />
          </ModalsProvider>
        </AppProviders>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, get, post, patch, queryClient, pendingNow: () => pending };
}

afterEach(() => {
  useModalsStore.getState().closeModal();
  vi.restoreAllMocks();
});

describe('project invitation prompt', () => {
  const invitation = {
    id: 91,
    user_id: 7,
    project_id: 42,
    task_id: null,
    unread: true,
    invitationStatus: 'pending' as const,
    type: 'info' as const,
    title: 'Project invitation',
    body: 'Sam invited you to join Alpha as a member.',
    time: new Date().toISOString(),
  };

  it('opens for a user with no projects and closes after accepting', async () => {
    vi.spyOn(api.projects, 'listProjects').mockResolvedValue([]);
    vi.spyOn(api.notifications, 'listNotifications').mockResolvedValueOnce([invitation]);
    const { post } = renderCheckIn({ reminders: [] });
    post.mockResolvedValueOnce({ data: { status: 'accepted' } });
    const dialog = await screen.findByRole('dialog', { name: 'Project invitation' });
    expect(within(dialog).getByRole('heading', { name: 'Alpha' })).toBeVisible();
    expect(within(dialog).getByText('Sam')).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Accept' }));
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/42\/invitations\/respond$/),
      { decision: 'accept' },
      expect.anything(),
    );
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('waits for the reminder to close and only prompts for new invitations after dismissal', async () => {
    vi.spyOn(api.notifications, 'listNotifications').mockResolvedValue([]);
    const { queryClient, post } = renderCheckIn();
    await screen.findByRole('dialog', { name: 'Your reminders' });
    const update = (items: typeof invitation[]) => {
      act(() => {
        queryClient.setQueryData([...queryKeys.notifications, 7], items);
      });
    };
    update([invitation]);
    expect(screen.queryByText('Project invitation')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'View task' }));
    await screen.findByRole('dialog', { name: 'Project invitation' });
    await userEvent.click(screen.getByRole('button', { name: 'Review later' }));
    expect(post).toHaveBeenCalledTimes(1);
    update([invitation, { ...invitation, id: 92, body: 'Kim invited you to join Beta.' }]);
    const dialog = await screen.findByRole('dialog', { name: 'Project invitation' });
    expect(within(dialog).getByText('Kim invited you to join Beta.')).toBeVisible();
    expect(within(dialog).queryByRole('heading', { name: 'Alpha' })).toBeNull();
  });

  it('reopens when its notification is selected in the drawer', async () => {
    vi.spyOn(api.notifications, 'listNotifications').mockResolvedValue([invitation]);
    const { post } = renderCheckIn({ reminders: [] });
    await screen.findByRole('dialog', { name: 'Project invitation' });
    await userEvent.click(screen.getByRole('button', { name: 'Review later' }));
    act(() => useModalsStore.getState().setDrawerOpen(true));
    expect(screen.queryByRole('dialog', { name: 'Project invitation' })).toBeNull();

    await userEvent.click(await screen.findByRole('button', { name: 'Project invitation' }));
    const dialog = await screen.findByRole('dialog', { name: 'Project invitation' });
    expect(within(dialog).getByRole('heading', { name: 'Alpha' })).toBeVisible();
    expect(useModalsStore.getState().drawerOpen).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it('stays quiet about a read invitation but still shows it on request', async () => {
    vi.spyOn(api.notifications, 'listNotifications').mockResolvedValue([
      { ...invitation, unread: false },
      { ...invitation, id: 92, body: 'Kim invited you to join Beta as a member.' },
    ]);
    renderCheckIn({ reminders: [] });
    expect(await screen.findByRole('heading', { name: 'Beta' })).toBeVisible();
    expect(screen.queryByText('Alpha')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Review later' }));

    act(() =>
      useModalsStore.getState().openModal({ id: 'projectInvitations', notificationIds: [91] }),
    );
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeVisible();
  });

  it('does not hold other dialogs back when its invitation cannot be loaded', async () => {
    vi.spyOn(api.notifications, 'listNotifications').mockRejectedValue(new Error('Network down'));
    const { queryClient } = renderCheckIn({ reminders: [] });
    await waitFor(() =>
      expect(queryClient.getQueryState([...queryKeys.notifications, 7])?.status).toBe('error'),
    );
    act(() =>
      useModalsStore.getState().openModal({ id: 'projectInvitations', notificationIds: [91] }),
    );
    await waitFor(() => expect(useModalsStore.getState().modal).toBeNull());
  });

  it('answers several invitations one by one in the same dialog', async () => {
    const second = { ...invitation, id: 92, body: 'Kim invited you to join Beta as a member.' };
    vi.spyOn(api.notifications, 'listNotifications')
      .mockResolvedValueOnce([invitation, second])
      .mockResolvedValue([second]);
    const { post } = renderCheckIn({ reminders: [] });
    post.mockResolvedValueOnce({ data: { status: 'declined' } });
    const dialog = await screen.findByRole('dialog', { name: 'Project invitations' });
    expect(within(dialog).getByText('2 waiting')).toBeVisible();
    const [first] = within(dialog).getAllByRole('listitem');
    await userEvent.click(within(first).getByRole('button', { name: 'Decline' }));
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/42\/invitations\/respond$/),
      { decision: 'decline' },
      expect.anything(),
    );
    expect(await within(dialog).findByText('1 waiting')).toBeVisible();
    expect(within(dialog).queryByText('Alpha')).toBeNull();
    expect(within(dialog).getByText('Beta')).toBeVisible();
  });
});

describe('member reminder prompt (UC 2.13)', () => {
  it('opens by itself for the assignee and lists the waiting task in the read-only modal', async () => {
    renderCheckIn();
    expect(await screen.findByText('Your reminders')).toBeVisible();
    expect(screen.getByText('1 task')).toBeVisible();
    expect(screen.getByText('First Project')).toBeVisible();
    expect(screen.getByText('To Do')).toBeVisible();
    expect(screen.getByText('Review interactive prototype HTML draft')).toBeVisible();
    expect(screen.getByText('Walk through the clay-style prototype.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'View task' })).toBeVisible();
    expect(screen.getByText(/1 task \("Review interactive prototype HTML draft"\) awaits your confirmation\./)).toBeVisible();
  });

  it('marks reminders as read and closes the modal when clicking View task', async () => {
    const { post, pendingNow } = renderCheckIn();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View task' }));
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/reminders\/read$/),
      undefined,
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByText('Your reminders')).toBeNull());
    expect(pendingNow()).toHaveLength(0);
  });

  it('shows an error alert if marking reminders as read fails', async () => {
    const { post } = renderCheckIn();
    post.mockRejectedValueOnce(new Error('Network down'));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
    expect(screen.getByText('Your reminders')).toBeVisible();
  });

  it('is also shown while the task is on-going', async () => {
    renderCheckIn({
      reminders: [
        reminder({
          content: '"Finalize the API contract" is still in progress.',
          task: { ...reminder().task, title: 'Finalize the API contract', status: 'on-going' },
        }),
      ],
    });
    expect(await screen.findByText('Your reminders')).toBeVisible();
    expect(screen.getByText('On Going')).toBeVisible();
    expect(screen.getByText('Finalize the API contract')).toBeVisible();
  });

  it('stays quiet when no reminder is waiting', async () => {
    renderCheckIn({ reminders: [] });
    expect(await screen.findByText('No tasks are waiting for your check-in.')).toBeVisible();
    expect(screen.queryByText('Your reminders')).toBeNull();
    expect(screen.getByRole('button', { name: 'No reminders waiting' })).toBeDisabled();
  });

  it('counts a waiting reminder on the alerts badge', async () => {
    renderCheckIn();
    expect(await screen.findByLabelText('1 unread')).toBeVisible();
  });
});

describe('manager review reminder (UC 2.13)', () => {
  it('reminds the manager about a task waiting for review in the read-only modal', async () => {
    renderCheckIn({ role: 'manager', reminders: [], toReview: [reviewReminder()] });
    expect(await screen.findByText('Your reminders')).toBeVisible();
    expect(screen.getByText('Validate the keyboard flow')).toBeVisible();
    expect(screen.getByText('In Review')).toBeVisible();
    expect(screen.getByRole('button', { name: 'View task' })).toBeVisible();
    expect(screen.getByText(/has been waiting for your review/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open review reminder' })).toBeVisible();
  });

  it('includes both assigned tasks and review tasks for a manager', async () => {
    renderCheckIn({ role: 'manager', reminders: [reminder()], toReview: [reviewReminder()] });
    expect(await screen.findByText('Your reminders')).toBeVisible();
    expect(screen.getByText('2 tasks')).toBeVisible();
    expect(screen.getByText('Review interactive prototype HTML draft')).toBeVisible();
    expect(screen.getByText('Validate the keyboard flow')).toBeVisible();
  });

  it('says so when nothing is waiting on the manager at all', async () => {
    renderCheckIn({ role: 'manager', reminders: [], toReview: [] });
    expect(
      await screen.findByText('Nothing is waiting on you: no unconfirmed task, no task to review.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'No reminders waiting' })).toBeDisabled();
  });
});
