import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { useModalsStore } from '@/stores/modalsStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { NotificationsDrawer } from './NotificationsDrawer';

afterEach(() => {
  useModalsStore.getState().setDrawerOpen(false);
  useModalsStore.getState().closeModal();
  vi.restoreAllMocks();
});

function setupDrawer(options: { notifications?: unknown[]; reminders?: unknown[] } = {}) {
  const { notifications = [], reminders = [] } = options;
  useSessionStore.getState().setSession({
    role: 'member',
    token: 'tok',
    member: { id: 7, name: 'Alex', fullName: 'Alex Nguyen', initials: 'AN', avatarColor: '' },
  });
  useProjectScopeStore.getState().setScope(1);
  useModalsStore.getState().setDrawerOpen(true);

  vi.spyOn(axios, 'get').mockImplementation((url: string) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (path === '/api/7/notifications') return Promise.resolve({ data: notifications });
    if (path === '/api/7/reminders') return Promise.resolve({ data: reminders });
    if (path === '/api/7/projects')
      return Promise.resolve({ data: [{ id: 1, name: 'UniFlow', platform: 'Discord' }] });
    if (path.endsWith('/role')) return Promise.resolve({ data: 'member' });
    return Promise.resolve({ data: [] });
  });
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { success: true } });

  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <AppProviders queryClient={createQueryClient()}>
          <NotificationsDrawer />
        </AppProviders>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, post };
}

describe('NotificationsDrawer', () => {
  it('renders empty state when there are no check-ins or notifications', async () => {
    setupDrawer();
    expect(await screen.findByText('Notifications & prompts')).toBeVisible();
    expect(await screen.findByText("You're all caught up.")).toBeVisible();
  });

  it('renders check-in items and notifications, opens check-in modal, and marks all read', async () => {
    const now = Date.now();
    const { post } = setupDrawer({
      reminders: [
        {
          user_id: 7,
          project_id: 1,
          task_id: 42,
          audience: 'member',
          content: 'Check in on task 42',
          date: new Date(now).toISOString(),
          task: {
            id: 42,
            title: 'Task 42',
            description: 'Desc',
            status: 'to-do',
            assigned_time: new Date(now - 3600_000).toISOString(),
            due_date: new Date(now + 3600_000).toISOString(),
          },
        },
      ],
      notifications: [
        {
          id: 11,
          user_id: 7,
          project_id: 1,
          task_id: 42,
          created_at: new Date(now).toISOString(),
          unread: true,
          task_title: 'Task 42',
          due_date: null,
          kind: 'task',
          event: 'assigned',
          actor_id: 2,
          note: 'You were assigned Task 42',
          feedback_id: null,
        },
      ],
    });

    const user = userEvent.setup();
    expect(await screen.findByText('Check in on task 42')).toBeVisible();
    expect(await screen.findByText('You were assigned Task 42')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/7\/projects\/1\/notifications\/mark-all-read$/),
        undefined,
        expect.anything(),
      ),
    );
    expect(await screen.findByText('All notifications marked as read.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Check in on task 42/ }));
    expect(useModalsStore.getState().drawerOpen).toBe(false);
    expect(useModalsStore.getState().modal).toEqual({ id: 'checkIn', taskId: 42 });
  });
});
