import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskFeedback } from '@/types';
import { renderBoard } from './boardTestUtils';

afterEach(() => vi.restoreAllMocks());

describe('Task board details', () => {
  it.each(['', '&feedback=6'])(
    'shows the rework status in task details without adding a board column (%s)',
    async (feedbackParam) => {
      renderBoard({
        path: `/tasks?taskId=99&projectId=1${feedbackParam}`,
        extraTasks: [
          {
            id: 99,
            title: 'Parent task awaiting rework',
            status: 'rework-requested',
            project_id: 1,
            user_id: 7,
            description: '',
            personal: false,
            assigned_time: '2026-11-19T08:00:00',
            due_date: null,
            sprint_id: null,
            purpose_id: null,
            parent_task_id: null,
            attachments: [],
            review: null,
          },
        ],
      });
      const dialog = await screen.findByRole('dialog');
      const result = await within(dialog).findByRole('group', { name: 'Submitted evaluation' });
      expect(within(result).getByText('Rework requested')).toHaveClass('tag-red');
      expect(
        screen.queryByRole('region', { name: 'Rework requested column' }),
      ).not.toBeInTheDocument();
    },
  );

  it('saves a status change from the task detail via the current backend', async () => {
    const { patch } = renderBoard({ path: '/tasks?taskId=4&projectId=1' });
    const dialog = await screen.findByRole('dialog');
    const reviewBox = await within(dialog).findByRole('textbox', { name: 'Review' });
    const submitBtn = within(dialog).getByRole('button', { name: 'Submit review' });
    expect(submitBtn).toBeDisabled();
    await userEvent.type(reviewBox, 'Looks solid and ready.');
    expect(submitBtn).toBeEnabled();
    await userEvent.click(submitBtn);
    expect(await screen.findByText('Moved "Review prototype" to Done.')).toBeVisible();
    const result = await within(dialog).findByRole('group', { name: 'Submitted evaluation' });
    expect(result).toHaveFocus();
    expect(within(result).getByText('Accepted')).toHaveClass('tag-green');
    expect(result).toHaveTextContent('Looks solid and ready.');
    expect(reviewBox).not.toBeInTheDocument();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/4\/status$/),
      { expected_status: 'in-review', status: 'done', review: 'Looks solid and ready.' },
      expect.anything(),
    );
  });

  it('opens and accepts a pending task on the current backend without requesting new routes', async () => {
    const { get, post } = renderBoard({
      scope: 'ALL',
      path: '/tasks?taskId=1&projectId=2',
      legacyTaskApi: true,
    });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Accept task' }));
    expect(
      await within(screen.getByRole('region', { name: 'To Do column' })).findByText(
        'Awaiting acceptance',
      ),
    ).toBeVisible();
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/tasks/1/accept'),
      undefined,
      expect.objectContaining({ params: { user_id: 7 } }),
    );
    const paths = get.mock.calls.map(([url]) => new URL(url).pathname);
    expect(paths).toContain('/api/7/projects/2/tasks/1');
    expect(paths).not.toContain('/api/tasks/1');
    expect(paths).not.toContain('/api/tasks/1/feedback');
    expect(paths).not.toContain('/api/tasks/1/feedbacks');
  });

  it('opens from a focused card and closes on Escape', async () => {
    renderBoard();
    const card = (await screen.findByText('Review prototype')).closest('article')!;
    card.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Assignee')).toBeVisible();
    expect(within(dialog).getByRole('region', { name: 'Evaluation' })).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Submit review' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Feedback' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card).toHaveFocus();
  });

  it('hides the Feedback card when viewing a completed task in Done', async () => {
    renderBoard({ path: '/tasks?taskId=5&projectId=1' });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Set up repository')).toBeVisible();
    expect(within(dialog).queryByRole('region', { name: 'Feedback' })).not.toBeInTheDocument();
  });

  it.each([
    { scope: 2, path: '/tasks?taskId=2&projectId=1', title: 'Build project board', memberId: 7 },
    {
      scope: 1,
      path: '/tasks?taskId=6&projectId=2',
      title: 'Private in second project',
      memberId: 8,
    },
  ])('hides Feedback on "$title" opened outside the board scope', async (scenario) => {
    renderBoard(scenario);
    const dialog = await screen.findByRole('dialog', { name: scenario.title });
    await waitFor(() => expect(dialog).toHaveStyle({ maxWidth: '620px' }));
    expect(within(dialog).queryByRole('region', { name: 'Feedback' })).not.toBeInTheDocument();
  });

  it('hides Feedback on a manager-assigned-to-self task opened by another member', async () => {
    const { get } = renderBoard({
      memberId: 8,
      role: 'member',
      managerId: 7,
      path: '/tasks?taskId=2&projectId=1',
    });
    const dialog = await screen.findByRole('dialog', { name: 'Build project board' });
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/7\/projects\/1\/role$/)),
    );
    await waitFor(() => expect(dialog).toHaveStyle({ maxWidth: '620px' }));
    expect(within(dialog).queryByRole('region', { name: 'Feedback' })).not.toBeInTheDocument();
  });

  it('opens a pending notification in the correct project and accepts it as the assignee', async () => {
    const { post } = renderBoard({ scope: 'ALL', path: '/tasks?taskId=1&projectId=2' });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Second Project')).toBeVisible();
    // Accepting is a forward move like any other, so it goes through the board's
    // confirmation step rather than posting straight from the dialog.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Accept task' }));
    const confirm = await screen.findByRole('dialog');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Accept task' }));
    expect(post).toHaveBeenCalledWith(expect.stringContaining('/tasks/1/accept'), undefined, {
      headers: { Authorization: 'Bearer board-test-session' },
    });
    // The task dialog stays open on its now-accepted task, as it does for every other
    // status change; only the confirmation step closes.
    expect(
      await within(screen.getByRole('region', { name: 'To Do column' })).findByText(
        'Awaiting acceptance',
      ),
    ).toBeVisible();
    expect(await screen.findByRole('dialog')).toBeVisible();
  });

  it('displays long S3/Backblaze attachment URLs as clean filenames in Task Detail', async () => {
    const attachmentUrl =
      'https://s3.us-east-005.backblazeb2.com/uniflow-bucket/tasks/a1b2c3d4e5f678901234567890abcdef_architecture%20spec.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=123456';
    const webUrl = 'https://docs.example.com/guide';
    renderBoard({
      path: '/tasks?taskId=99&projectId=1',
      extraTasks: [
        {
          id: 99,
          title: 'Review S3 attachment',
          status: 'to-do',
          project_id: 1,
          user_id: 7,
          description: 'Verify attachment display.',
          personal: false,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-11-21T17:00:00+07:00',
          sprint_id: 11,
          purpose_id: 21,
          parent_task_id: null,
          attachments: [attachmentUrl, webUrl],
          review: null,
        },
      ],
    });
    const dialog = await screen.findByRole('dialog');
    const fileLink = await within(dialog).findByRole('link', { name: 'architecture spec.pdf' });
    expect(fileLink).toHaveAttribute('href', attachmentUrl);
    expect(within(dialog).getByRole('link', { name: webUrl })).toHaveAttribute('href', webUrl);
  });
});

describe('Consolidated task feedback', () => {
  const older: TaskFeedback = {
    id: 5,
    taskId: 1,
    projectId: 2,
    fromId: 7,
    reason: 'scope',
    status: 'resent',
    message: 'Earlier question',
    reply: 'Scope clarified',
    proposedDueDate: null,
  };
  const active: TaskFeedback = {
    ...older,
    id: 6,
    status: 'open',
    message: 'Current question',
    reply: null,
  };

  it('makes Scope easy to identify and prompts for the requested change', async () => {
    renderBoard({ scope: 'ALL', path: '/tasks?taskId=1&projectId=2' });
    const user = userEvent.setup();
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    await user.click(within(panel).getByRole('button', { name: 'Send feedback' }));
    const form = within(panel).getByRole('form', { name: 'Send feedback' });
    const scope = within(form).getByRole('button', { name: 'Scope' });
    await user.click(scope);
    expect(scope).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(form).getByRole('textbox', { name: 'Requested scope change' }),
    ).toHaveAccessibleDescription('What should be added, removed, or clarified?');
    expect(within(form).queryByLabelText('Suggested deadline')).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Deadline' }));
    expect(within(form).getByLabelText('Suggested deadline')).toBeVisible();
  });

  it('shows one panel, keeps the active feedback visible, and collapses older items', async () => {
    const { get } = renderBoard({
      scope: 'ALL',
      path: '/tasks?taskId=1&projectId=2',
      feedback: [
        older,
        active,
        { ...active, id: 7, fromId: 8, message: 'Other member’s feedback' },
      ],
    });
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    expect(within(panel).getAllByText('Current question')).toHaveLength(1);
    expect(within(panel).getByText('Current question').parentElement).toHaveTextContent(
      'Requested change',
    );
    expect(within(panel).getByText('Earlier question').closest('details')).not.toHaveAttribute(
      'open',
    );
    expect(within(panel).queryByText('Other member’s feedback')).not.toBeInTheDocument();
    await userEvent.click(within(panel).getByText('Show 1 more'));
    expect(within(panel).getByText('Scope clarified').closest('details')).toHaveAttribute('open');
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/feedbacks'))).toHaveLength(1);
  });

  it('shows the feedback linked from a notification even when an open item is newer', async () => {
    renderBoard({
      scope: 'ALL',
      path: '/tasks?taskId=1&projectId=2&feedback=5',
      feedback: [older, active],
    });
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    expect(within(panel).getByText('Earlier question').closest('li')).toHaveClass('is-focused');
    expect(within(panel).getByText('Current question').closest('details')).not.toHaveAttribute(
      'open',
    );
  });

  it('lets a manager send a reply directly from the unified feedback card', async () => {
    const { post } = renderBoard({
      path: '/tasks?taskId=4&projectId=1&feedback=6',
      feedback: [{ ...active, taskId: 4, projectId: 1, fromId: 8 }],
    });
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Reply' }));
    await userEvent.type(
      within(panel).getByLabelText('Reply to member'),
      'Use the narrower scope.',
    );
    await userEvent.click(within(panel).getByRole('button', { name: 'Send reply' }));
    expect(await within(panel).findByText('Use the narrower scope.')).toBeVisible();
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/api/7/projects/1/feedbacks/6/reply'),
      { manager_feedback: 'Use the narrower scope.', status: 'open' },
      { headers: { Authorization: 'Bearer board-test-session' } },
    );
  });
  it('includes the selected deadline with an offset in the feedback request', async () => {
    const { post } = renderBoard({ scope: 'ALL', path: '/tasks?taskId=1&projectId=2' });
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Send feedback' }));
    const form = within(panel).getByRole('form', { name: 'Send feedback' });
    const dateInput = within(form)
      .getByLabelText('Suggested deadline')
      .parentElement?.querySelector('input[type="date"]');
    fireEvent.change(dateInput!, { target: { value: '2026-12-01' } });
    await userEvent.type(within(form).getByRole('textbox'), 'Allow time for device testing.');
    await userEvent.click(within(form).getByRole('button', { name: 'Send feedback' }));
    expect(await within(panel).findByText('Allow time for device testing.')).toBeVisible();
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/2\/tasks\/1\/feedbacks$/),
      expect.objectContaining({
        task_id: 1,
        project_id: 2,
        requester_id: 7,
        reason: 'deadline',
        member_feedback: 'Allow time for device testing.',
        requested_due_date: '2026-12-01T23:59:00',
        status: 'open',
      }),
      expect.anything(),
    );
  });

  it('rejects feedback in one request and releases the task to the member', async () => {
    const { post, rows } = renderBoard({
      path: '/tasks?taskId=11&projectId=1&feedback=6',
      feedback: [{ ...active, taskId: 11, projectId: 1, fromId: 8 }],
    });
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    expect(rows.find(({ id }) => id === 11)!.status).toBe('pending-accept');
    await userEvent.click(within(panel).getByRole('button', { name: 'Reject' }));
    await userEvent.type(within(panel).getByRole('textbox'), 'Keep the original scope.');
    await userEvent.click(within(panel).getByRole('button', { name: 'Reject feedback' }));
    expect(await screen.findByText(/The task moved to To Do/)).toBeVisible();
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/11$/),
      {
        task: expect.objectContaining({ id: 11, status: 'to-do', title: 'Device rollout' }),
        feedback: expect.objectContaining({
          id: 6,
          status: 'feedback_rejected',
          manager_response: 'Keep the original scope.',
        }),
      },
      expect.anything(),
    );
    expect(rows.find(({ id }) => id === 11)!.status).toBe('to-do');
  });
  it('resends the task and its changed metadata in one feedback request', async () => {
    const { post } = renderBoard({
      path: '/tasks?taskId=11&projectId=1&feedback=6',
      feedback: [{ ...active, taskId: 11, projectId: 1, fromId: 8 }],
    });
    const panel = await screen.findByRole('region', { name: 'Feedback' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Resend update' }));
    // Resending reuses the Create task form, so it answers in its own dialog.
    const resendDialog = await screen.findByRole('dialog', { name: /Update and resend task/ });
    expect(within(resendDialog).getByDisplayValue('Device rollout')).toBeVisible();
    await userEvent.type(
      within(resendDialog).getByLabelText('Note to member (optional)'),
      'Scope clarified.',
    );
    await userEvent.click(
      within(resendDialog).getByRole('button', { name: 'Update and resend task' }),
    );
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/11$/),
      {
        task: expect.objectContaining({
          id: 11,
          project_id: 1,
          title: 'Device rollout',
          description: 'Deliver the assigned work.',
          user_id: 8,
          purpose_id: 21,
          sprint_id: 11,
          due_date: '2026-11-21T23:59:00',
        }),
        feedback: expect.objectContaining({
          id: 6,
          task_id: 11,
          project_id: 1,
          manager_response: 'Scope clarified.',
          status: 'resent',
        }),
      },
      expect.anything(),
    );
  });

  it('lets a manager delete a pending official task from the task dialog', async () => {
    const { del } = renderBoard({ path: '/tasks?taskId=11&projectId=1' });
    // Every task names itself in the dialog now, pending ones included; this one used to
    // open a separate dialog titled "Task details".
    const dialog = await screen.findByRole('dialog', { name: /Device rollout/ });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Delete task' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete pending task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete task' }));

    expect(await screen.findByText('Deleted pending task "Device rollout".')).toBeVisible();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/11$/),
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets the owner delete a personal task from the task dialog', async () => {
    const { del } = renderBoard({
      path: '/tasks?taskId=98&projectId=1',
      extraTasks: [
        {
          id: 98,
          title: 'Personal checklist',
          status: 'in-review',
          project_id: 1,
          user_id: 7,
          description: 'Check personal items.',
          personal: true,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-11-21T17:00:00+07:00',
          sprint_id: null,
          purpose_id: null,
          parent_task_id: null,
          attachments: [],
          review: null,
        },
      ],
    });
    const dialog = await screen.findByRole('dialog', { name: 'Personal checklist' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete task' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete personal task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete task' }));

    expect(await screen.findByText('Deleted personal task "Personal checklist".')).toBeVisible();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/98$/),
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets a member self-review and complete their own personal task in In Review', async () => {
    const { patch } = renderBoard({
      role: 'member',
      path: '/tasks?taskId=97&projectId=1',
      extraTasks: [
        {
          id: 97,
          title: 'Personal study plan',
          status: 'in-review',
          project_id: 1,
          user_id: 7,
          description: 'Review my study milestones.',
          personal: true,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-11-21T17:00:00+07:00',
          sprint_id: null,
          purpose_id: null,
          parent_task_id: null,
          attachments: [],
          review: null,
        },
      ],
    });
    const dialog = await screen.findByRole('dialog', { name: 'Personal study plan' });
    const evalSection = within(dialog).getByRole('region', { name: 'Evaluation' });
    expect(dialog).toHaveStyle({ maxWidth: '620px' });
    expect(evalSection.closest('.manage-layout')).toHaveClass('is-single');
    expect(
      within(evalSection).queryByText('This task is currently in manager review.'),
    ).not.toBeInTheDocument();
    expect(within(evalSection).queryByRole('button', { name: 'Rework' })).not.toBeInTheDocument();

    const completeBtn = within(evalSection).getByRole('button', { name: 'Complete task' });
    expect(completeBtn).toBeEnabled();

    await userEvent.type(
      within(evalSection).getByRole('textbox', { name: 'Self-review' }),
      'Finished all practice sets.',
    );
    const submitBtn = within(evalSection).getByRole('button', {
      name: 'Complete with self-review',
    });
    await userEvent.click(submitBtn);

    expect(await screen.findByText('Moved "Personal study plan" to Done.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/97\/status$/),
      { expected_status: 'in-review', status: 'done', review: 'Finished all practice sets.' },
      expect.anything(),
    );
    expect(await within(dialog).findByText('Self-review')).toBeVisible();
    expect(
      within(evalSection).getByRole('group', { name: 'Submitted evaluation' }),
    ).toHaveTextContent('Completed');
    expect(within(dialog).getByText('Finished all practice sets.')).toBeVisible();
  });

  it('lets a member complete their own personal task without writing a review', async () => {
    const { patch } = renderBoard({
      role: 'member',
      path: '/tasks?taskId=96&projectId=1',
      extraTasks: [
        {
          id: 96,
          title: 'Quick personal errand',
          status: 'in-review',
          project_id: 1,
          user_id: 7,
          description: 'Finish personal checklist.',
          personal: true,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-11-21T17:00:00+07:00',
          sprint_id: null,
          purpose_id: null,
          parent_task_id: null,
          attachments: [],
          review: null,
        },
      ],
    });
    const dialog = await screen.findByRole('dialog', { name: 'Quick personal errand' });
    const evalSection = within(dialog).getByRole('region', { name: 'Evaluation' });
    await userEvent.click(within(evalSection).getByRole('button', { name: 'Complete task' }));

    expect(await screen.findByText('Moved "Quick personal errand" to Done.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/96\/status$/),
      { expected_status: 'in-review', status: 'done' },
      expect.anything(),
    );
  });
});

describe('Editing a saved task', () => {
  /** Reading is the default state; every change below starts by asking to edit. */
  const openEditor = async (detail: HTMLElement) => {
    await userEvent.click(await within(detail).findByRole('button', { name: 'Edit' }));
    return screen.findByRole('dialog', { name: 'Edit task' });
  };

  it('holds the sprint and purpose until Save, then sends them in one request', async () => {
    const { patch } = renderBoard({ path: '/tasks?taskId=7&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));

    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Sprint' }), '11');
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Purpose' }), '21');
    // Picking an option is a draft, not a write.
    expect(patch).not.toHaveBeenCalled();
    expect(within(dialog).getByText('2 unsaved changes')).toBeVisible();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/7$/),
      { purpose_id: 21, sprint_id: 11 },
      expect.objectContaining({ headers: { Authorization: 'Bearer board-test-session' } }),
    );
    expect(await screen.findByText('Saved 2 changes.')).toBeVisible();
  });

  it('sends only the field that moved, and clears a sprint', async () => {
    const { patch } = renderBoard({ path: '/tasks?taskId=3&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));

    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Sprint' }), '');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/3$/),
      { sprint_id: null },
      expect.anything(),
    );
    expect(await screen.findByText('Saved the change.')).toBeVisible();
  });

  it('asks once before discarding a draft, and keeps it when asked to', async () => {
    const { patch } = renderBoard({ path: '/tasks?taskId=7&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Sprint' }), '11');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(within(dialog).getByText('Discard your changes?')).toBeVisible();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(within(dialog).getByRole('combobox', { name: 'Sprint' })).toHaveValue('11');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    const detail = await screen.findByRole('dialog');
    expect(within(detail).getByRole('button', { name: 'Edit' })).toBeVisible();
    expect(within(detail).queryByRole('combobox', { name: 'Sprint' })).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it('keeps sprint and purpose read-only for a member who may still edit links', async () => {
    renderBoard({ role: 'member', path: '/tasks?taskId=2&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));
    expect(within(dialog).getByRole('textbox', { name: 'Task title' })).toHaveValue(
      'Build project board',
    );
    expect(within(dialog).getByRole('combobox', { name: 'Sprint' })).toBeDisabled();
    expect(within(dialog).getByRole('combobox', { name: 'Purpose' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Add link' })).toBeVisible();
  });

  it('stages a link the assignee adds, and sends it on Save', async () => {
    const { post } = renderBoard({ role: 'member', path: '/tasks?taskId=2&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));

    const field = within(dialog).getByRole('textbox', { name: 'Link to add' });
    await userEvent.type(field, 'https://docs.example.com/spec');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    expect(post).not.toHaveBeenCalled();
    expect(within(dialog).getByText('1 unsaved change')).toBeVisible();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(post).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/2\/resources$/),
      { link: 'https://docs.example.com/spec' },
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: expect.stringContaining('Bearer ') }),
      }),
    );
    expect(await screen.findByText('Saved the change.')).toBeVisible();
  });

  it('stages a file the assignee attaches, and uploads it on Save', async () => {
    const { post } = renderBoard({ role: 'member', path: '/tasks?taskId=2&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));

    // A saved task takes files as well as links now, the way the creation modal does.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Attach a file' }));
    const file = new File(['spec body'], 'spec.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(dialog).getByLabelText('Files to attach'), file);

    // Staged, not sent: the file is listed and Save is what uploads it.
    expect(within(dialog).getByText('spec.pdf')).toBeVisible();
    expect(within(dialog).getByText('1 unsaved change')).toBeVisible();
    expect(post).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(post).toHaveBeenCalled());

    const [url, body] = post.mock.calls.at(-1)!;
    expect(url).toMatch(/\/api\/7\/projects\/1\/tasks\/2\/resources$/);
    // The link form of this route stays JSON; a file goes as multipart, since the browser
    // cannot know the object key the server will store.
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).getAll('files')).toEqual([file]);
    expect(await screen.findByText('Saved the change.')).toBeVisible();

    // And the round trip shows up: the server stores an object key and signs it on the next
    // read, which the dialog renders as the plain filename, not a signed URL.
    const detail = await screen.findByRole('dialog', { name: 'Build project board' });
    expect(await within(detail).findByRole('link', { name: 'spec.pdf' })).toBeVisible();
  });

  it('refuses to save a link that was typed but never added', async () => {
    const { post } = renderBoard({ role: 'member', path: '/tasks?taskId=2&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));

    // One link added, a second one typed and forgotten: Save would otherwise drop it
    // without a word while writing the first.
    const field = () => within(dialog).getByRole('textbox', { name: 'Link to add' });
    await userEvent.type(field(), 'https://docs.example.com/spec');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    await userEvent.type(field(), 'https://docs.example.com/plan');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Add or clear this link before saving.',
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('shows a link marked for removal until Save, and can put it back', async () => {
    const { del } = renderBoard({
      role: 'member',
      path: '/tasks?taskId=2&projectId=1',
      extraTasks: [],
    });
    const dialog = await openEditor(await screen.findByRole('dialog'));
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Link to add' }),
      'https://docs.example.com/spec',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved the change.')).toBeVisible();

    const reopened = await openEditor(await screen.findByRole('dialog'));
    const label = 'https://docs.example.com/spec';
    await userEvent.click(
      await within(reopened).findByRole('button', { name: `Remove link ${label}` }),
    );
    // Marked, not gone: the link is still listed and the removal is still reversible.
    expect(within(reopened).getByTitle(label)).toBeVisible();
    expect(del).not.toHaveBeenCalled();

    await userEvent.click(within(reopened).getByRole('button', { name: `Keep link ${label}` }));
    expect(within(reopened).getByText('No changes yet')).toBeVisible();

    await userEvent.click(within(reopened).getByRole('button', { name: `Remove link ${label}` }));
    await userEvent.click(within(reopened).getByRole('button', { name: 'Save changes' }));
    expect(del).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/2\/resources\/500$/),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: expect.stringContaining('Bearer ') }),
      }),
    );
  });

  it('refuses a link that is not a web address without calling the server', async () => {
    const { post } = renderBoard({ path: '/tasks?taskId=2&projectId=1' });
    const dialog = await openEditor(await screen.findByRole('dialog'));

    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Link to add' }), 'spec.pdf');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    expect(
      await within(dialog).findByText('Enter a link starting with http:// or https://'),
    ).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });

  it('opens a separate edit form with locked task fields and the same footer pattern', async () => {
    renderBoard({ path: '/tasks?taskId=7&projectId=1' });
    const detail = await screen.findByRole('dialog');
    const detailFooter = detail.querySelector('.modal-footer') as HTMLElement;
    expect(within(detailFooter).getByRole('button', { name: 'Edit' })).toBeVisible();
    expect(within(detailFooter).getByRole('button', { name: 'Start task' })).toBeVisible();

    const editor = await openEditor(detail);
    expect(detail).not.toBeInTheDocument();
    const editorFooter = editor.querySelector('.modal-footer') as HTMLElement;
    expect(within(editorFooter).getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(within(editorFooter).getByRole('button', { name: 'Cancel' })).toBeVisible();
    expect(within(editorFooter).getByText('No changes yet')).toBeVisible();
    for (const label of [
      'Task title',
      'Description',
      'Project',
      'Assignee',
      'Deadline',
      'Personal',
    ]) {
      expect(within(editor).getByLabelText(label)).toBeDisabled();
    }
    expect(within(editor).getByRole('combobox', { name: 'Purpose' })).toBeEnabled();
    expect(within(editor).getByRole('combobox', { name: 'Sprint' })).toBeEnabled();
  });

  it('offers no way in once the task is in review, and says why', async () => {
    renderBoard({ path: '/tasks?taskId=4&projectId=1' });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Review prototype')).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(
      within(dialog).getByText(/A task in review or done can no longer be edited/),
    ).toBeVisible();
  });
});
