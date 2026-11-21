import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBoard } from '@/features/tasks/boardTestUtils';
import type { TaskFeedback } from '@/types';

afterEach(() => vi.restoreAllMocks());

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
      expect(get.mock.calls.some(([url]) => url.endsWith('/tasks/4/feedback'))).toBe(true);
    },
  );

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
      expect.stringMatching(/\/api\/tasks\/1\/feedback$/),
      {
        reason: 'scope',
        member_feedback: 'Which browsers should I test?',
        requested_due_date: null,
      },
      expect.anything(),
    );
  });
});
