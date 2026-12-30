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
      expect(dialog).toHaveStyle({ maxWidth: '880px' });
      expect(result.closest('.manage-layout')).not.toHaveClass('is-single');
      expect(within(result).getByText('Rework requested')).toHaveClass('tag-red');
      expect(
        screen.queryByRole('region', { name: 'Rework requested column' }),
      ).not.toBeInTheDocument();
    },
  );

  it('offers both accept and rework when opened directly on an official task in review', async () => {
    const { patch } = renderBoard({ path: '/tasks?taskId=4&projectId=1' });
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('button', { name: 'Submit review' }),
    ).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Accept' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByRole('button', { name: 'Rework' })).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rework' }));
    expect(
      within(dialog).getByRole('button', { name: 'Continue to rework' }),
    ).toBeDisabled();
    expect(patch).not.toHaveBeenCalled();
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

  it('opens a pending notification in the correct project and offers Accept task for the assignee', async () => {
    const { post } = renderBoard({ scope: 'ALL', path: '/tasks?taskId=1&projectId=2' });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Second Project')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Accept task' })).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });

  it('displays long S3/Backblaze attachment URLs as clean filenames in Task Detail', async () => {
    const attachmentUrl =
      'https://s3.us-east-005.backblazeb2.com/uniflow-bucket/tasks/a1b2c3d4e5f678901234567890abcdef_architecture%20spec.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=123456';
    const webUrl = 'https://docs.example.com/guide';
    renderBoard({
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
    const card = (await screen.findByText('Review S3 attachment')).closest('article')!;
    expect(card).toHaveTextContent('2 resources');
    expect(within(card).queryByRole('link')).toBeNull();
    await userEvent.click(within(card).getByTitle('2 resources'));
    const dialog = await screen.findByRole('dialog');
    const fileLink = await within(dialog).findByRole('link', { name: 'architecture spec.pdf' });
    expect(fileLink).toHaveAttribute('href', attachmentUrl);
    expect(within(dialog).getByRole('link', { name: webUrl })).toHaveAttribute('href', webUrl);
  });

  it('keeps the two-column layout with a Loading feedback placeholder while task details load', async () => {
    const user = userEvent.setup();
    const { get } = renderBoard({ role: 'member', memberId: 7, scope: 1 });
    const card = (await screen.findByText('Build project board')).closest('article')!;

    const baseGet = get.getMockImplementation()!;
    let resolveFeedback!: (value: { data: unknown[] }) => void;
    get.mockImplementation((url: string, config?: unknown) => {
      if (new URL(url, 'http://localhost').pathname.endsWith('/feedbacks')) {
        return new Promise((resolve) => {
          resolveFeedback = resolve;
        }) as ReturnType<typeof baseGet>;
      }
      return baseGet(url, config as never);
    });

    await user.click(card);
    const dialog = await screen.findByRole('dialog', { name: 'Build project board' });
    expect(dialog).toHaveStyle({ maxWidth: '880px' });
    expect(within(dialog).getByText('Loading feedback…')).toBeVisible();
    expect(within(dialog).queryByRole('region', { name: 'Feedback' })).not.toBeInTheDocument();

    resolveFeedback({ data: [] });
    expect(await within(dialog).findByRole('region', { name: 'Feedback' })).toBeVisible();
    expect(within(dialog).queryByText('Loading feedback…')).not.toBeInTheDocument();
  });

  it('advances an ongoing task to In Review from Task Detail without stale-status flash', async () => {
    const user = userEvent.setup();
    const { get, patch } = renderBoard({
      role: 'member',
      memberId: 7,
      scope: 1,
      feedback: [
        {
          id: 31,
          taskId: 3,
          projectId: 1,
          fromId: 7,
          reason: 'scope',
          message: 'Clarify API pagination',
          proposedDueDate: null,
          reply: 'Use cursor pagination.',
          status: 'open',
        },
      ],
    });

    const card = (await screen.findByText('Connect APIs')).closest('article')!;
    await user.click(card);
    const detailDialog = await screen.findByRole('dialog', { name: 'Connect APIs' });
    expect(await within(detailDialog).findByRole('region', { name: 'Feedback' })).toBeVisible();
    expect(within(detailDialog).queryByRole('region', { name: 'Evaluation' })).not.toBeInTheDocument();

    const basePatch = patch.getMockImplementation()!;
    let resolvePatch!: () => void;
    patch.mockImplementationOnce(
      (url: string, body?: unknown, config?: unknown) =>
        new Promise((resolve) => {
          resolvePatch = () => resolve(basePatch(url, body, config as never));
        }) as ReturnType<typeof basePatch>,
    );

    // Block background taskDetail refetch after the move so the test proves syncTaskDetailCache
    // updates TaskModal synchronously without waiting on a fresh GET.
    const baseGet = get.getMockImplementation()!;
    let blockNextDetailGet = false;
    get.mockImplementation((url: string, config?: unknown) => {
      if (blockNextDetailGet && new URL(url, 'http://localhost').pathname.endsWith('/tasks/3')) {
        return new Promise(() => {}) as ReturnType<typeof baseGet>;
      }
      return baseGet(url, config as never);
    });

    await user.click(within(detailDialog).getByRole('button', { name: 'Send to review' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Send task to review?' });
    blockNextDetailGet = true;
    await user.click(within(confirmDialog).getByRole('button', { name: 'Move to In Review' }));

    // Confirmation modal remains open with a busy label while the move is in flight.
    expect(within(confirmDialog).getByRole('button', { name: 'Moving…' })).toBeDisabled();

    resolvePatch();
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Send task to review?' })).not.toBeInTheDocument(),
    );

    // TaskModal immediately displays Evaluation and collapsed Feedback with no stale flash.
    expect(await screen.findByText('Moved "Connect APIs" to In Review.')).toBeVisible();
    const reopenedDialog = await screen.findByRole('dialog', { name: 'Connect APIs' });
    expect(within(reopenedDialog).getByRole('region', { name: 'Evaluation' })).toBeVisible();
    expect(within(reopenedDialog).getByRole('button', { name: 'Feedback' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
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
      expect.stringContaining('/api/7/projects/1/tasks/4'),
      expect.objectContaining({
        feedback: expect.objectContaining({
          id: 6,
          manager_response: 'Use the narrower scope.',
          status: 'closed',
        }),
      }),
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
    await waitFor(() =>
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
      ),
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
    const evaluation = await within(dialog).findByRole('region', { name: 'Evaluation' });
    expect(dialog).toHaveStyle({ maxWidth: '880px' });
    expect(evaluation.closest('.manage-layout')).not.toHaveClass('is-single');
    expect(evaluation.closest('.manage-aside')).toBeInTheDocument();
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

    const close = within(dialog).getByRole('button', { name: 'Close' });
    await userEvent.click(close);
    expect(within(dialog).getByText('Discard your changes?')).toBeVisible();
    const keep = within(dialog).getByRole('button', { name: 'Keep editing' });
    expect(keep).toHaveFocus();
    await userEvent.click(close);
    expect(keep).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toHaveFocus();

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
    const save = within(dialog).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    await userEvent.hover(save.parentElement!);
    expect(save.parentElement).toHaveAccessibleDescription(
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
    const save = within(reopened).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription('Make a change before saving.');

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
    const message = 'Enter a link starting with http:// or https://';
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    const save = within(dialog).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription(message);
    expect(post).not.toHaveBeenCalled();
  });

  it('opens a separate edit form with locked task fields and the same footer pattern', async () => {
    renderBoard({ path: '/tasks?taskId=7&projectId=1' });
    const detail = await screen.findByRole('dialog');
    expect(within(detail).queryByRole('region', { name: /attachments/i })).toBeNull();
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

  it('hides Edit and the lock notice when the task is in review', async () => {
    renderBoard({ path: '/tasks?taskId=4&projectId=1' });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Review prototype')).toBeVisible();
    expect(within(dialog).queryByRole('region', { name: /attachments/i })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(
      within(dialog).queryByText(/A task in review or done can no longer be edited/),
    ).toBeNull();
  });

  it('lets a personal task owner edit title, description, purpose, deadline, sprint, and resources while keeping project, assignee, and personal locked', async () => {
    const { patch } = renderBoard({
      role: 'member',
      path: '/tasks?taskId=99&projectId=1',
      extraTasks: [
        {
          id: 99,
          title: 'Test personal task',
          status: 'to-do',
          project_id: 1,
          user_id: 7,
          description: 'Initial notes',
          personal: true,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-12-16T17:00:00+07:00',
          sprint_id: null,
          purpose_id: null,
          parent_task_id: null,
          attachments: [],
          review: null,
        },
      ],
    });
    const editor = await openEditor(await screen.findByRole('dialog', { name: 'Test personal task' }));

    for (const label of ['Project', 'Assignee', 'Personal']) {
      expect(within(editor).getByLabelText(label)).toBeDisabled();
    }

    const titleInput = within(editor).getByRole('textbox', { name: /Task title/ });
    const descriptionInput = within(editor).getByRole('textbox', { name: 'Description' });
    const purposeSelect = within(editor).getByRole('combobox', { name: 'Purpose' });
    const deadlineInput = within(editor).getByLabelText(/Deadline/);
    const sprintSelect = within(editor).getByRole('combobox', { name: 'Sprint' });

    expect(titleInput).toBeEnabled();
    expect(descriptionInput).toBeEnabled();
    expect(purposeSelect).toBeEnabled();
    expect(deadlineInput).toBeEnabled();
    expect(sprintSelect).toBeEnabled();
    expect(within(editor).getByRole('textbox', { name: 'Link to add' })).toBeEnabled();

    const save = within(editor).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    await userEvent.hover(save.parentElement!);
    expect(save.parentElement).toHaveAccessibleDescription('Make a change before saving.');
    await userEvent.clear(titleInput);
    await userEvent.clear(deadlineInput);
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription('Enter a task title.');
    await userEvent.type(titleInput, 'Updated personal task');
    expect(save.parentElement).toHaveAccessibleDescription('Choose a deadline.');
    fireEvent.change(deadlineInput, { target: { value: '2026-11-18' } });
    expect(save.parentElement).toHaveAccessibleDescription(
      'Deadline cannot be earlier than the task’s created date.',
    );
    fireEvent.submit(deadlineInput.closest('form')!);
    expect(patch).not.toHaveBeenCalled();
    await userEvent.clear(descriptionInput);
    await userEvent.selectOptions(purposeSelect, '21');
    await userEvent.clear(deadlineInput);
    await userEvent.type(deadlineInput, '2026-12-20');
    await userEvent.selectOptions(sprintSelect, '11');

    expect(within(editor).getByText('5 unsaved changes')).toBeVisible();
    await userEvent.click(within(editor).getByRole('button', { name: 'Save changes' }));

    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/99$/),
      {
        title: 'Updated personal task',
        description: null,
        due_date: expect.stringMatching(/^2026-12-20T23:59:00[+-]\d{2}:\d{2}$/),
        purpose_id: 21,
        sprint_id: 11,
      },
      expect.anything(),
    );
    expect(await screen.findByText('Saved 5 changes.')).toBeVisible();
  });
});
