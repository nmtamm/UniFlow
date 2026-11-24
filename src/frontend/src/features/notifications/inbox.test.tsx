import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBoard } from '@/features/tasks/boardTestUtils';
import { useModalsStore } from '@/stores/modalsStore';
import type { TaskFeedback } from '@/types';

afterEach(() => vi.restoreAllMocks());

/** An inactivity reminder as GET /{user}/notifications serves it (UC 2.13). */
function reminderCard(overrides: Record<string, unknown> = {}) {
  return {
    id: 900,
    user_id: 7,
    project_id: 1,
    task_id: 2,
    created_at: '2026-11-20T09:00:00Z',
    unread: true,
    task_title: 'Build project board',
    due_date: null,
    kind: 'task',
    event: 'reminder',
    actor_id: null,
    note: 'No activity detected since this task was assigned.',
    feedback_id: null,
    reminder_id: 1201,
    ...overrides,
  };
}

const scopeFeedback: TaskFeedback = {
  id: 5,
  taskId: 4,
  projectId: 1,
  fromId: 8,
  reason: 'scope',
  status: 'open',
  message: 'Can we narrow the browser matrix?',
  reply: null,
  proposedDueDate: null,
};

describe('Task feedback notifications', () => {
  it.each([false, true])(
    'opens the exact feedback referenced by the notification (wrapped=%s)',
    async (wrappedNotifications) => {
      const { get } = renderBoard({
        path: '/notifications',
        showNotifications: true,
        wrappedNotifications,
        feedback: [scopeFeedback, { ...scopeFeedback, id: 6, message: 'Another scope question' }],
      });
      const notification = await screen.findByRole('button', {
        name: /Can we narrow the browser matrix/,
      });
      await userEvent.click(notification);
      const panel = await screen.findByRole('region', { name: 'Feedback' });
      expect(within(panel).getByText(scopeFeedback.message).closest('li')).toHaveClass(
        'is-focused',
      );
      expect(
        within(panel).getByText('Another scope question').closest('details'),
      ).not.toHaveAttribute('open');
      expect(get.mock.calls.some(([url]) => url.endsWith('/api/7/feedbacks'))).toBe(true);
    },
  );

  it('shows an inactivity reminder as its own card and opens the check-in prompt', async () => {
    renderBoard({
      path: '/notifications',
      showNotifications: true,
      extraNotifications: [reminderCard({ event: 'reminder_resent' })],
    });
    const card = await screen.findByRole('button', { name: /sent the check-in reminder again/ });
    expect(within(card).getByText('UniFlow')).toBeVisible();
    expect(within(card).getByText('Build project board')).toBeVisible();

    await userEvent.click(card);
    expect(useModalsStore.getState().modal).toEqual({ id: 'checkIn', reminderId: 1201 });
  });

  it('sends Scope feedback without a proposed deadline and keeps the task pending', async () => {
    const { post } = renderBoard({ scope: 'ALL', path: '/tasks?taskId=1&projectId=2' });
    const user = userEvent.setup();
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    await user.click(within(panel).getByRole('button', { name: 'Send feedback' }));
    const form = within(panel).getByRole('form', { name: 'Send feedback' });
    await user.click(within(form).getByRole('button', { name: 'Scope' }));
    await user.type(
      within(form).getByLabelText('Requested scope change'),
      'Which browsers should I test?',
    );
    await user.click(within(form).getByRole('button', { name: 'Send feedback' }));
    expect(await within(panel).findByText('Which browsers should I test?')).toBeVisible();
    expect(within(panel).getByRole('button', { name: 'Accept task' })).toBeVisible();
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/2\/tasks\/1\/feedbacks$/),
      {
        id: null,
        task_id: 1,
        project_id: 2,
        requester_id: 7,
        reason: 'scope',
        member_feedback: 'Which browsers should I test?',
        manager_response: null,
        requested_due_date: null,
        status: 'open',
      },
      expect.anything(),
    );
  });
});
