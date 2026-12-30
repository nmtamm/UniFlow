import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { KANBAN_STATUSES } from '@/utils/task';
import { drag, dropTask } from './boardDragTestUtils';
import { renderBoard } from './boardTestUtils';

async function confirmStatusMove(target: 'On Going' | 'In Review') {
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: `Move to ${target}` }));
}

afterEach(() => vi.restoreAllMocks());

describe('Interactive Task Board', () => {
  it('renders every status column and filters by actual sprint and purpose', async () => {
    renderBoard();
    // One column per TaskStatus (5 columns: Pending, To Do, On Going, In Review, Done).
    expect(await screen.findAllByRole('region', { name: / column$/ })).toHaveLength(
      KANBAN_STATUSES.length,
    );
    expect(screen.queryByRole('region', { name: 'Rework column' })).not.toBeInTheDocument();
    const todo = screen.getByRole('region', { name: 'To Do column' });
    expect(within(todo).getAllByTitle('Drag to move card')).toHaveLength(2);
    expect(within(todo).getByRole('button', { name: 'Drag handle for task 2' })).toContainElement(
      within(todo).getByRole('heading', { name: 'Build project board' }),
    );
    await userEvent.click(screen.getByLabelText('Filter by sprint'));
    await userEvent.click(await screen.findByRole('option', { name: 'Unsprinted' }));
    expect(screen.queryByText('Build project board')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Purpose' }));
    expect(
      within(screen.getByRole('region', { name: 'No purpose' })).getByText('Uncategorized task'),
    ).toBeVisible();
  });

  it('shows only metadata that the board and sprint group do not already provide', async () => {
    renderBoard();
    const card = (await screen.findByText('Build project board')).closest('article')!;
    expect(within(card).queryByText('#2')).not.toBeInTheDocument();
    expect(card).not.toHaveTextContent('Sprint 1');
    expect(card).not.toHaveTextContent('First Project');
    expect(card).not.toHaveTextContent('Deliver the assigned work.');
    expect(screen.getByText('Uncategorized task').closest('article')).not.toHaveTextContent('No due date');
    await userEvent.click(screen.getByRole('button', { name: 'Sprint' }));
    const grouped = screen.getByText('Build project board').closest('article')!;
    expect(grouped).not.toHaveTextContent('Sprint 1');
    expect(within(grouped).queryByText('#2')).not.toBeInTheDocument();
  });

  it('uses per-project permissions and refreshes when scope changes', async () => {
    renderBoard({ scope: 'ALL' });
    const secondCard = (await screen.findByText('My review in second project')).closest('article')!;
    expect(secondCard).toHaveTextContent('Second Project');
    expect(screen.getByLabelText('Filter by member')).toHaveTextContent('All project members');
    expect(screen.getByText('Peer task in second project')).toBeInTheDocument();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drag handle for task 9' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Drag handle for task 4' })).toBeVisible();

    act(() => useProjectScopeStore.getState().setScope(2));
    expect(await screen.findByText('My review in second project')).toBeInTheDocument();
    expect(screen.queryByText('Review prototype')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Filter by member')).toHaveTextContent('Alex (you)');
    expect(screen.queryByText('Peer task in second project')).not.toBeInTheDocument();
  });

  it('defaults to the current assignee for a member and lets them read team progress', async () => {
    renderBoard({ role: 'member', scope: 2 });
    expect(await screen.findByText('My review in second project')).toBeVisible();
    const filter = screen.getByLabelText('Filter by member');
    expect(filter).toHaveTextContent('Alex (you)');
    expect(screen.queryByText('Peer task in second project')).not.toBeInTheDocument();

    await userEvent.click(filter);
    await userEvent.click(await screen.findByRole('option', { name: 'All project members' }));
    expect(screen.getByText('My review in second project')).toBeVisible();
    const peerCard = screen.getByRole('article', {
      name: 'Peer task in second project. Open details',
    });
    expect(within(peerCard).queryByTitle('Drag to move card')).not.toBeInTheDocument();
    expect(within(peerCard).queryByRole('button', { name: '✓ Approve' })).not.toBeInTheDocument();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();

    await userEvent.click(filter);
    await userEvent.click(await screen.findByRole('option', { name: 'Robin Tran' }));
    expect(peerCard).toBeVisible();
    expect(screen.queryByText('My review in second project')).not.toBeInTheDocument();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();

    await userEvent.click(within(peerCard).getByText('Peer task in second project'));
    expect(
      await screen.findByRole('dialog', { name: 'Peer task in second project' }),
    ).toBeVisible();
  });

  it('keeps another member’s personal task private when a board link is opened', async () => {
    renderBoard({ role: 'member', scope: 2, path: '/tasks?projectId=2&taskId=6' });
    const dialog = await screen.findByRole('dialog', { name: 'Task details' });
    expect(await within(dialog).findByText('Task not found')).toBeVisible();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();
  });

  it('lists existing tasks through the user-scoped endpoint', async () => {
    const { get } = renderBoard({ scope: 'ALL' });
    expect(await screen.findByText('Build project board')).toBeVisible();
    expect(screen.getByText('My review in second project')).toBeVisible();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();
    const paths = get.mock.calls.map(([url]) => new URL(url, 'http://localhost').pathname);
    expect(paths).toEqual(
      expect.arrayContaining(['/api/7/projects/1/tasks', '/api/7/projects/2/tasks']),
    );
    expect(paths).not.toContain('/api/projects/1/tasks');
  });

  it('writes one status update when a second drop is triggered during the same request', async () => {
    const { rows, post, patch } = renderBoard();
    const before = { ...rows.find(({ id }) => id === 2)! };
    const save = patch.getMockImplementation()!;
    let finishSave!: () => void;
    patch.mockImplementationOnce(
      (...args) =>
        new Promise((resolve) => {
          finishSave = () => resolve(save(...args));
        }),
    );

    await screen.findByText(before.title);
    dropTask(2, 'to-do', 'on-going');
    await confirmStatusMove('On Going');
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    dropTask(2, 'to-do', 'on-going');
    expect(
      screen.queryByText('Moved "Build project board" to On Going.'),
    ).not.toBeInTheDocument();
    act(finishSave);
    expect(await screen.findByText('Moved "Build project board" to On Going.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/2\/status$/),
      { expected_status: before.status, status: 'on-going' },
      expect.anything(),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('asks for confirmation before moving to On Going or In Review and does nothing on cancel', async () => {
    const { patch } = renderBoard();
    await screen.findByText('Build project board');
    dropTask(2, 'to-do', 'on-going');
    const dialog = await screen.findByRole('dialog', { name: 'Start this task?' });
    expect(within(dialog).getByText('Build project board')).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole('region', { name: 'To Do column' })).getByText('Build project board'),
    ).toBeVisible();
  });

  it('uses the existing REST API when a task is dropped into the next column', async () => {
    const { patch } = renderBoard();
    await screen.findByText('Connect APIs');
    dropTask(3, 'on-going', 'in-review');
    await confirmStatusMove('In Review');
    expect(await screen.findByText('Moved "Connect APIs" to In Review.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/3\/status$/),
      { expected_status: 'on-going', status: 'in-review' },
      expect.anything(),
    );
    expect(
      within(screen.getByRole('region', { name: 'In Review column' })).getByText('Connect APIs'),
    ).toBeVisible();
  });

  it.each(['keyboard', 'mouse'])('moves forward through the %s drag sensor', async (sensor) => {
    const { patch } = renderBoard();
    const handle = await screen.findByRole('button', { name: 'Drag handle for task 3' });
    const viewport = document.documentElement;
    const width = vi.spyOn(viewport, 'clientWidth', 'get').mockReturnValue(1024);
    const height = vi.spyOn(viewport, 'clientHeight', 'get').mockReturnValue(768);
    const rectangles = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const column = this.closest<HTMLElement>('[data-rfd-droppable-id]');
        if (!column) return new DOMRect(0, 0, 1024, 768);
        const index = KANBAN_STATUSES.indexOf(
          column.dataset.rfdDroppableId as (typeof KANBAN_STATUSES)[number],
        );
        const left = index * 200;
        return this === column
          ? new DOMRect(left, 60, 180, 350)
          : new DOMRect(left + 10, 70, 160, 60);
      });

    try {
      if (sensor === 'keyboard') {
        handle.focus();
        fireEvent.keyDown(handle, { keyCode: 32 });
        await screen.findByText('Drop here');
        fireEvent.keyDown(handle, { keyCode: 39 });
        fireEvent.keyDown(handle, { keyCode: 32 });
      } else {
        fireEvent.mouseDown(handle, { clientX: 490, clientY: 100, button: 0 });
        fireEvent.mouseMove(window, { clientX: 500, clientY: 100, buttons: 1 });
        await screen.findByText('Drop here');
        fireEvent.mouseMove(window, { clientX: 690, clientY: 100, buttons: 1 });
        await waitFor(() =>
          expect(
            screen
              .getByRole('region', { name: 'In Review column' })
              .querySelector('[data-rfd-droppable-id]'),
          ).toHaveClass('bg-primary/[0.08]'),
        );
        fireEvent.mouseUp(window, { clientX: 690, clientY: 100, button: 0 });
        fireEvent(
          handle.closest('article')!,
          Object.assign(new Event('transitionend', { bubbles: true }), {
            propertyName: 'transform',
          }),
        );
      }
      const dialog = await screen.findByRole('dialog', { name: 'Send task to review?' });
      expect(patch).not.toHaveBeenCalled();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Move to In Review' }));
      expect(await screen.findByText('Moved "Connect APIs" to In Review.')).toBeVisible();
      expect(patch).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/3\/status$/),
        { expected_status: 'on-going', status: 'in-review' },
        expect.anything(),
      );
      expect(
        within(screen.getByRole('region', { name: 'In Review column' })).getByText('Connect APIs'),
      ).toBeVisible();
    } finally {
      rectangles.mockRestore();
      width.mockRestore();
      height.mockRestore();
    }
  });

  it('highlights only the next column and rejects skip and backward drops', async () => {
    const { post, patch } = renderBoard({ legacyTaskApi: true });
    await screen.findByText('Connect APIs');
    act(() =>
      drag.start!(
        {
          draggableId: '3',
          source: { droppableId: 'on-going', index: 0 },
          mode: 'FLUID',
          type: 'DEFAULT',
        },
        { announce: () => undefined },
      ),
    );
    expect(
      within(screen.getByRole('region', { name: 'In Review column' })).getByText('Drop here'),
    ).toBeVisible();
    expect(screen.getAllByText('Drop here')).toHaveLength(1);
    dropTask(3, 'on-going', 'on-going');
    expect(screen.queryByText('Drop here')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    dropTask(3, 'on-going', 'done');
    dropTask(3, 'on-going', 'to-do');
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole('region', { name: 'On Going column' })).getByText('Connect APIs'),
    ).toBeVisible();
  });

  it('groups by sprint across projects and combines sprint, member and status filters', async () => {
    const { rows, patch } = renderBoard({
      scope: 'ALL',
      sprints: [
        { id: 11, name: 'Sprint 1', project_id: 1 },
        { id: 22, name: 'Sprint 1', project_id: 2 },
      ],
    });
    for (const row of rows) {
      if (row.project_id === 2) row.sprint_id = 22;
    }
    await screen.findByText('Build project board');
    expect(screen.queryByRole('button', { name: 'Time' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sprint' }));

    const first = screen.getByRole('region', { name: 'Sprint 1 (First Project)' });
    const second = screen.getByRole('region', { name: 'Sprint 1 (Second Project)' });
    expect(within(first).getByText('Build project board')).toBeVisible();
    expect(within(second).getByText('My review in second project')).toBeVisible();
    expect(within(second).queryByText('Private in second project')).toBeNull();
    expect(
      within(screen.getByRole('region', { name: 'Unsprinted' })).getByText('Uncategorized task'),
    ).toBeVisible();

    await userEvent.click(screen.getByLabelText('Filter by sprint'));
    await userEvent.click(await screen.findByRole('option', { name: 'Sprint 1 (Second Project)' }));
    await userEvent.click(screen.getByLabelText('Filter by member'));
    await userEvent.click(await screen.findByRole('option', { name: 'Alex (you)' }));
    await userEvent.click(screen.getByLabelText('Filter by status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Pending' }));
    expect(first).not.toBeInTheDocument();
    expect(screen.getAllByRole('region', { name: / column$/ })).toHaveLength(1);
    expect(within(second).getByText('Awaiting acceptance')).toBeVisible();
    expect(within(second).queryByTitle('Drag to move card')).toBeNull();
    dropTask(1, 'pending-accept', 'to-do');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it('saves a member drop into In Review and sends no write for a drop into Done', async () => {
    const { patch } = renderBoard({ role: 'member' });
    await screen.findByText('Connect APIs');
    dropTask(3, 'on-going', 'in-review');
    await confirmStatusMove('In Review');
    expect(await screen.findByText('Moved "Connect APIs" to In Review.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/3\/status$/),
      { expected_status: 'on-going', status: 'in-review' },
      expect.anything(),
    );
    dropTask(3, 'in-review', 'done');
    expect(patch).toHaveBeenCalledTimes(1);
    const review = screen.getByRole('region', { name: 'In Review column' });
    expect(within(review).getByText('Connect APIs')).toBeVisible();
    expect(within(review).queryByRole('button', { name: 'Drag handle for task 3' })).toBeNull();
  });

  it('opens Task Detail when dragging a reviewed task to Done and requires a review for official tasks', async () => {
    const { patch } = renderBoard();
    await screen.findByText('Review prototype');
    dropTask(4, 'in-review', 'done');
    expect(patch).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog', { name: 'Review prototype' });
    const submitBtn = within(dialog).getByRole('button', { name: 'Submit review' });
    expect(submitBtn).toBeDisabled();
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Review' }),
      'Verified via drag',
    );
    await userEvent.click(submitBtn);
    expect(await screen.findByText('Moved "Review prototype" to Done.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/4\/status$/),
      { expected_status: 'in-review', status: 'done', review: 'Verified via drag' },
      expect.anything(),
    );
    expect(
      await within(dialog).findByRole('group', { name: 'Submitted evaluation' }),
    ).toHaveFocus();
  });

  it('does not complete a task when Done is cancelled and details are reopened', async () => {
    const { patch } = renderBoard();
    const cardTitle = await screen.findByText('Review prototype');
    dropTask(4, 'in-review', 'done');
    expect(await screen.findByRole('button', { name: 'Submit review' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(cardTitle);
    const dialog = await screen.findByRole('dialog', { name: 'Review prototype' });
    expect(within(dialog).getByRole('button', { name: 'Submit review' })).toBeDisabled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('lets only the assignee accept a pending task via drag with confirmation', async () => {
    const { post } = renderBoard({ scope: 'ALL' });
    const myPending = (await screen.findByText('Awaiting acceptance')).closest('article')!;
    const peerPending = screen.getByText('Device rollout').closest('article')!;

    expect(within(myPending).queryByRole('button', { name: 'Accept task' })).toBeNull();
    expect(within(myPending).getByTitle('Drag to move card')).toBeInTheDocument();
    expect(within(peerPending).queryByRole('button', { name: 'Accept task' })).not.toBeInTheDocument();
    expect(within(peerPending).queryByText('Waiting for acceptance')).not.toBeInTheDocument();
    expect(within(peerPending).queryByTitle('Drag to move card')).not.toBeInTheDocument();

    dropTask(1, 'pending-accept', 'to-do');
    const confirmDialog = await screen.findByRole('dialog', { name: 'Accept this task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Accept task' }));
    expect(await screen.findByText('Moved "Awaiting acceptance" to To Do.')).toBeVisible();
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/2\/tasks\/1\/accept$/),
      undefined,
      expect.anything(),
    );
  });

  it.each([
    [
      'server acknowledges without saving',
      () => Promise.resolve({ data: { success: true } }),
      'The server did not save the requested status. Try again.',
    ],
    [
      'network fails',
      () => Promise.reject(new AxiosError('Network Error')),
      'Could not update the task. Try again.',
    ],
  ])('restores and reloads the board when the %s', async (_, result, message) => {
    const { get, patch } = renderBoard();
    patch.mockImplementationOnce(result);
    await screen.findByText('Build project board');
    dropTask(2, 'to-do', 'on-going');
    await confirmStatusMove('On Going');
    expect(await screen.findByText(message)).toBeVisible();
    expect(
      await within(screen.getByRole('region', { name: 'To Do column' })).findByText(
        'Build project board',
      ),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        get.mock.calls.filter(([url]) => new URL(url, 'http://localhost').pathname === '/api/7/projects/1/tasks'),
      ).toHaveLength(2),
    );
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('moves a card immediately, then restores and refetches it after a 409', async () => {
    const { get, patch } = renderBoard();
    const conflict = new AxiosError('This task changed. Reload and try again.');
    conflict.response = {
      status: 409,
      data: { detail: conflict.message },
    } as typeof conflict.response;
    let rejectMove!: () => void;
    patch.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectMove = () => reject(conflict);
        }),
    );
    await screen.findByText('Build project board');
    dropTask(2, 'to-do', 'on-going');
    await confirmStatusMove('On Going');
    expect(
      within(screen.getByRole('region', { name: 'On Going column' })).getByText(
        'Build project board',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(rejectMove);
    expect(await screen.findByText('This task changed. Reload and try again.')).toBeVisible();
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'To Do column' })).getByText(
          'Build project board',
        ),
      ).toBeVisible(),
    );

    await waitFor(() =>
      expect(get.mock.calls.filter(([url]) => url.endsWith('/projects/1/tasks'))).toHaveLength(2),
    );
    dropTask(2, 'to-do', 'on-going');
    await confirmStatusMove('On Going');
    expect(await screen.findByText('Moved "Build project board" to On Going.')).toBeVisible();
  });

  it('keeps deletion in details for managed pending tasks', async () => {
    const { del } = renderBoard({ scope: 'ALL' });
    const managedPending = (await screen.findByText('Device rollout')).closest('article')!;
    const nonManagedPending = screen.getByText('Awaiting acceptance').closest('article')!;

    expect(
      within(nonManagedPending).queryByRole('button', { name: /delete pending task/i }),
    ).not.toBeInTheDocument();

    expect(within(managedPending).queryByRole('button', { name: /delete/i })).toBeNull();
    await userEvent.click(managedPending);
    const detail = await screen.findByRole('dialog', { name: 'Device rollout' });
    await userEvent.click(await within(detail).findByRole('button', { name: 'Delete task' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete pending task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete task' }));

    expect(await screen.findByText('Deleted pending task "Device rollout".')).toBeVisible();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/11$/),
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByText('Device rollout')).not.toBeInTheDocument());
  });

  it('lets owners delete their personal task in any status through details', async () => {
    const { del } = renderBoard({
      extraTasks: [
        {
          id: 98,
          title: 'Personal retro notes',
          status: 'done',
          project_id: 1,
          user_id: 7,
          description: 'Private retrospective notes.',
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
    const personalCard = (await screen.findByText('Personal retro notes')).closest('article')!;
    expect(within(personalCard).queryByText('#98')).not.toBeInTheDocument();
    expect(personalCard).toHaveAccessibleDescription(/Personal task/);
    expect(within(personalCard).queryByRole('button', { name: /delete/i })).toBeNull();
    await userEvent.click(personalCard);
    const detail = await screen.findByRole('dialog', { name: 'Personal retro notes' });
    await userEvent.click(await within(detail).findByRole('button', { name: 'Delete task' }));
    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete personal task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete task' }));

    expect(await screen.findByText('Deleted personal task "Personal retro notes".')).toBeVisible();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/98$/),
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByText('Personal retro notes')).not.toBeInTheDocument());
  });

  it.each(['Done cleanly.', ''])(
    'lets a member drag their own personal task to Done with optional self-review (%s)',
    async (review) => {
      const { patch } = renderBoard({
        role: 'member',
        extraTasks: [
          {
            id: 97,
            title: 'Member personal review',
            status: 'in-review',
            project_id: 1,
            user_id: 7,
            description: 'Self-review via drag.',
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
      await screen.findByText('Member personal review');
      dropTask(97, 'in-review', 'done');
      expect(patch).not.toHaveBeenCalled();

      const dialog = await screen.findByRole('dialog', { name: 'Member personal review' });
      if (review)
        await userEvent.type(within(dialog).getByRole('textbox', { name: 'Self-review' }), review);
      await userEvent.click(
        within(dialog).getByRole('button', {
          name: review ? 'Complete with self-review' : 'Complete task',
        }),
      );

      expect(await screen.findByText('Moved "Member personal review" to Done.')).toBeVisible();
      expect(patch).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/97\/status$/),
        { expected_status: 'in-review', status: 'done', ...(review ? { review } : {}) },
        expect.anything(),
      );
    },
  );

  it('disables dragging and forbids managers from moving another member’s task from to-do to in-progress or in-progress to in-review', async () => {
    const { patch } = renderBoard({
      role: 'manager',
      scope: 1,
      extraTasks: [
        {
          id: 50,
          title: 'Robin todo task',
          status: 'to-do',
          project_id: 1,
          user_id: 8,
          description: 'Robin needs to do this.',
          personal: false,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-11-21T17:00:00+07:00',
          sprint_id: 11,
          purpose_id: 21,
          parent_task_id: null,
          attachments: [],
          review: null,
        },
        {
          id: 51,
          title: 'Robin ongoing task',
          status: 'on-going',
          project_id: 1,
          user_id: 8,
          description: 'Robin is doing this.',
          personal: false,
          assigned_time: '2026-11-19T08:00:00',
          due_date: '2026-11-21T17:00:00+07:00',
          sprint_id: 11,
          purpose_id: 21,
          parent_task_id: null,
          attachments: [],
          review: null,
        },
      ],
    });

    const robinTodo = (await screen.findByText('Robin todo task')).closest('article')!;
    const robinOngoing = (await screen.findByText('Robin ongoing task')).closest('article')!;

    // Manager (Alex, id=7) cannot drag Robin's tasks
    expect(within(robinTodo).queryByTitle('Drag to move card')).not.toBeInTheDocument();
    expect(within(robinOngoing).queryByTitle('Drag to move card')).not.toBeInTheDocument();

    // Manager also does not see "Start task" or "Send to review" action buttons on Robin's cards
    expect(within(robinTodo).queryByRole('button', { name: 'Start task' })).not.toBeInTheDocument();
    expect(within(robinOngoing).queryByRole('button', { name: 'Send to review' })).not.toBeInTheDocument();

    // Attempting to drop them results in no API patch and warning toast
    dropTask(50, 'to-do', 'on-going');
    expect(patch).not.toHaveBeenCalled();
    expect(await screen.findByText('This task cannot be moved by dragging.')).toBeVisible();

    dropTask(51, 'on-going', 'in-review');
    expect(patch).not.toHaveBeenCalled();
  });
});
