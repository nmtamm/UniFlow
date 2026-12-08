import { screen, waitFor, within } from '@testing-library/react';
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

it('marks only the clicked task notification as read', async () => {
  const { post } = renderBoard({
    path: '/notifications',
    showNotifications: true,
    scope: 'ALL',
    extraNotifications: [
      reminderCard({ event: 'assigned', note: 'Assignment notification' }),
      reminderCard({ id: 901, event: 'task_updated', note: 'Same task update' }),
      reminderCard({ id: 902, task_id: 4, event: 'assigned', note: 'Another task assignment' }),
      reminderCard({ id: 903, task_id: 1, project_id: 2, event: 'assigned', note: 'Other project' }),
    ],
  });
  const clicked = await screen.findByRole('button', { name: /Assignment notification/ });
  expect(screen.getAllByLabelText('Unread')).toHaveLength(4);
  post.mockResolvedValueOnce({ data: { success: true } });

  await userEvent.click(clicked);

  expect(post).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/api\/7\/projects\/1\/notifications\/900\/mark-read$/),
    undefined,
    expect.anything(),
  );
  expect(await screen.findByText('Build project board', { selector: 'h2' })).toBeVisible();
});

it('shows performance review reminders without tasks in All, with their unread status', async () => {
  const reminder = reminderCard({
    task_id: null,
    task_title: null,
    event: 'performance_review_reminder',
    note: 'You have pending performance reviews for Q4 2026.',
  });
  const { post } = renderBoard({
    path: '/notifications',
    showNotifications: true,
    extraNotifications: [
      reminder,
      reminderCard({ id: 902 }),
      reminderCard({
        id: 901,
        task_id: null,
        task_title: null,
        event: 'summary_created',
        note: 'The project summary is ready.',
      }),
    ],
  });
  const card = (await screen.findByText('Performance review reminder')).closest('li')!;
  expect(within(card).getByText('You have pending performance reviews for Q4 2026.')).toBeVisible();
  expect(within(card).getByLabelText('Unread')).toBeVisible();
  expect(within(card).queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByText('The project summary is ready.')).not.toBeInTheDocument();

  const user = userEvent.setup();
  const filter = screen.getByRole('button', { name: 'Performance Review 1' });
  await user.click(filter);
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Performance review reminder')).toBeVisible();
  expect(screen.queryByText('Build project board')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /^Tasks \d+$/ }));
  expect(screen.getByText('Build project board')).toBeVisible();
  expect(screen.queryByText('Performance review reminder')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /^All \d+$/ }));
  expect(screen.getByText('Performance review reminder')).toBeVisible();

  post.mockImplementationOnce(async () => {
    reminder.unread = false;
    return { data: { success: true } };
  });
  await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
  expect(post).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/7\/projects\/1\/notifications\/mark-all-read$/),
    undefined,
    expect.anything(),
  );
  await waitFor(() => expect(within(card).queryByLabelText('Unread')).not.toBeInTheDocument());
});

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
    expect(useModalsStore.getState().modal).toEqual({ id: 'checkIn', taskId: 2 });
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
    // Accepting is a status change, so it sits in the dialog footer with the others rather
    // than inside the feedback panel. Re-query on each attempt: sending the feedback
    // re-renders the dialog, which detaches an element captured before it.
    await waitFor(() =>
      expect(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Accept task' }),
      ).toBeVisible(),
    );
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
