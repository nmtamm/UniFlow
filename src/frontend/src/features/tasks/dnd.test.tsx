import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import type { DropResult, OnDragEndResponder, OnDragStartResponder } from '@hello-pangea/dnd';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { TASK_STATUSES } from '@/utils/task';
import { renderBoard } from './boardTestUtils';

const drag = vi.hoisted(() => ({
  start: null as OnDragStartResponder | null,
  end: null as OnDragEndResponder | null,
}));

vi.mock('@hello-pangea/dnd', async (importOriginal) => {
  const dnd = await importOriginal<typeof import('@hello-pangea/dnd')>();
  return {
    ...dnd,
    DragDropContext: (props: ComponentProps<typeof dnd.DragDropContext>) => {
      drag.end = props.onDragEnd;
      drag.start = props.onDragStart ?? null;
      return <dnd.DragDropContext {...props} />;
    },
  };
});

function dropTask(id: number, source: string, target: string) {
  const result: DropResult = {
    draggableId: String(id),
    source: { droppableId: source, index: 0 },
    destination: { droppableId: target, index: 0 },
    reason: 'DROP',
    mode: 'FLUID',
    type: 'DEFAULT',
    combine: null,
  };
  act(() => drag.end!(result, { announce: () => undefined }));
}

async function confirmStatusMove(target: 'In progress' | 'In review') {
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: `Move to ${target}` }));
}

afterEach(() => vi.restoreAllMocks());

describe('Interactive Task Board', () => {
  it('renders every status column and filters by actual sprint and purpose', async () => {
    renderBoard();
    // One column per TaskStatus (5 columns: Pending, To do, In progress, In review, Done).
    expect(await screen.findAllByRole('region', { name: / column$/ })).toHaveLength(
      TASK_STATUSES.length,
    );
    expect(screen.queryByRole('region', { name: 'Rework column' })).not.toBeInTheDocument();
    const todo = screen.getByRole('region', { name: 'To do column' });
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

  it('uses per-project permissions and refreshes when scope changes', async () => {
    renderBoard({ scope: 'ALL' });
    expect(await screen.findByText('My review in second project')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by member')).toHaveTextContent('All project members');
    expect(screen.getByText('Peer task in second project')).toBeInTheDocument();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();
    const myCard = screen.getByText('My review in second project').closest('article')!;
    expect(within(myCard).queryByRole('button', { name: 'Review task' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review task' })).toBeVisible();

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

  it('shows existing tasks on a deployment that only has the legacy task list', async () => {
    const { get } = renderBoard({ scope: 'ALL', legacyTaskApi: true });
    expect(await screen.findByText('Build project board')).toBeVisible();
    expect(screen.getByText('My review in second project')).toBeVisible();
    expect(screen.queryByText('Private in second project')).not.toBeInTheDocument();
    const paths = get.mock.calls.map(([url]) => new URL(url).pathname);
    expect(paths).toEqual(
      expect.arrayContaining(['/api/7/projects/1/tasks', '/api/7/projects/2/tasks']),
    );
    expect(paths).not.toContain('/api/projects/1/tasks');
  });

  it('writes one status update when a card button and a drop are triggered during the same request', async () => {
    const { rows, post, patch } = renderBoard({ legacyTaskApi: true });
    const before = { ...rows.find(({ id }) => id === 2)! };
    const save = post.getMockImplementation()!;
    let finishSave!: () => void;
    post.mockImplementationOnce(
      (...args) =>
        new Promise((resolve) => {
          finishSave = () => resolve(save(...args));
        }),
    );

    const card = (await screen.findByText(before.title)).closest('article')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Start task' }));
    await confirmStatusMove('In progress');
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    dropTask(2, 'to-do', 'on-going');
    expect(
      screen.queryByText('Moved "Build project board" to In progress.'),
    ).not.toBeInTheDocument();
    act(finishSave);
    expect(await screen.findByText('Moved "Build project board" to In progress.')).toBeVisible();
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/2$/),
      { task: { ...before, status: 'on-going' } },
      expect.anything(),
    );
    expect(patch).not.toHaveBeenCalled();
  });

  it('asks for confirmation before moving to In progress or In review and does nothing on cancel', async () => {
    const { patch } = renderBoard();
    const card = (await screen.findByText('Build project board')).closest('article')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Start task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start this task?' });
    expect(within(dialog).getByText('Build project board')).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole('region', { name: 'To do column' })).getByText('Build project board'),
    ).toBeVisible();
  });

  it('uses the existing REST API when a task is dropped into the next column', async () => {
    const { post } = renderBoard({ legacyTaskApi: true });
    await screen.findByText('Connect APIs');
    dropTask(3, 'on-going', 'in-review');
    await confirmStatusMove('In review');
    expect(await screen.findByText('Moved "Connect APIs" to In review.')).toBeVisible();
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/3$/),
      { task: expect.objectContaining({ id: 3, status: 'in-review' }) },
      expect.anything(),
    );
    expect(
      within(screen.getByRole('region', { name: 'In review column' })).getByText('Connect APIs'),
    ).toBeVisible();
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
      within(screen.getByRole('region', { name: 'In review column' })).getByText('Drop here'),
    ).toBeVisible();
    expect(screen.getAllByText('Drop here')).toHaveLength(1);
    dropTask(3, 'on-going', 'done');
    expect(screen.queryByText('Drop here')).not.toBeInTheDocument();
    dropTask(3, 'on-going', 'to-do');
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole('region', { name: 'In progress column' })).getByText('Connect APIs'),
    ).toBeVisible();
  });

  it('saves a member drop into In review and sends no write for a drop into Done', async () => {
    const { patch } = renderBoard({ role: 'member' });
    await screen.findByText('Connect APIs');
    dropTask(3, 'on-going', 'in-review');
    await confirmStatusMove('In review');
    expect(await screen.findByText('Moved "Connect APIs" to In review.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/3\/status$/),
      { expected_status: 'on-going', status: 'in-review' },
      expect.anything(),
    );
    dropTask(3, 'in-review', 'done');
    expect(patch).toHaveBeenCalledTimes(1);
    const review = screen.getByRole('region', { name: 'In review column' });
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
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Your review' }), 'Verified via drag');
    await userEvent.click(submitBtn);
    expect(await screen.findByText('Moved "Review prototype" to Done.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/4\/status$/),
      { expected_status: 'in-review', status: 'done', review: 'Verified via drag' },
      expect.anything(),
    );
  });

  it('lets only the assignee accept a pending task via drag or Accept task button with confirmation', async () => {
    const { post } = renderBoard({ scope: 'ALL' });
    const myPending = (await screen.findByText('Awaiting acceptance')).closest('article')!;
    const peerPending = screen.getByText('Device rollout').closest('article')!;

    expect(within(myPending).getByRole('button', { name: 'Accept task' })).toBeVisible();
    expect(within(myPending).getByTitle('Drag to move card')).toBeInTheDocument();
    expect(within(peerPending).queryByRole('button', { name: 'Accept task' })).not.toBeInTheDocument();
    expect(within(peerPending).getByText('Waiting for acceptance')).toBeVisible();
    expect(within(peerPending).queryByTitle('Drag to move card')).not.toBeInTheDocument();

    dropTask(1, 'pending-accept', 'to-do');
    const confirmDialog = await screen.findByRole('dialog', { name: 'Accept this task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Accept task' }));
    expect(await screen.findByText('Moved "Awaiting acceptance" to To do.')).toBeVisible();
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
    const { get, post } = renderBoard({ legacyTaskApi: true });
    post.mockImplementationOnce(result);
    const card = (await screen.findByText('Build project board')).closest('article')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Start task' }));
    await confirmStatusMove('In progress');
    expect(await screen.findByText(message)).toBeVisible();
    expect(
      await within(screen.getByRole('region', { name: 'To do column' })).findByText(
        'Build project board',
      ),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        get.mock.calls.filter(([url]) => new URL(url).pathname === '/api/7/projects/1/tasks'),
      ).toHaveLength(2),
    );
    expect(post).toHaveBeenCalledTimes(1);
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
    const card = (await screen.findByText('Build project board')).closest('article')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Start task' }));
    await confirmStatusMove('In progress');
    expect(
      within(screen.getByRole('region', { name: 'In progress column' })).getByText(
        'Build project board',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(rejectMove);
    expect(await screen.findByText('This task changed. Reload and try again.')).toBeVisible();
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'To do column' })).getByText(
          'Build project board',
        ),
      ).toBeVisible(),
    );

    await waitFor(() =>
      expect(get.mock.calls.filter(([url]) => url.endsWith('/projects/1/tasks'))).toHaveLength(2),
    );
    await userEvent.click(
      within(screen.getByText('Build project board').closest('article')!).getByRole('button', {
        name: 'Start task',
      }),
    );
    await confirmStatusMove('In progress');
    expect(await screen.findByText('Moved "Build project board" to In progress.')).toBeVisible();
  });

  it('lets managers delete a pending official task from the card and hides delete for non-managers', async () => {
    const { del } = renderBoard({ scope: 'ALL' });
    const managedPending = (await screen.findByText('Device rollout')).closest('article')!;
    const nonManagedPending = screen.getByText('Awaiting acceptance').closest('article')!;

    expect(
      within(nonManagedPending).queryByRole('button', { name: /delete pending task/i }),
    ).not.toBeInTheDocument();

    await userEvent.click(
      within(managedPending).getByRole('button', { name: 'Delete pending task "Device rollout"' }),
    );
    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete pending task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete task' }));

    expect(await screen.findByText('Deleted pending task "Device rollout".')).toBeVisible();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/11$/),
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByText('Device rollout')).not.toBeInTheDocument());
  });

  it('lets owners delete their personal task in any status from the board card', async () => {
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
        },
      ],
    });
    const personalCard = (await screen.findByText('Personal retro notes')).closest('article')!;
    await userEvent.click(
      within(personalCard).getByRole('button', {
        name: 'Delete personal task "Personal retro notes"',
      }),
    );
    const confirmDialog = await screen.findByRole('dialog', { name: 'Delete personal task?' });
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete task' }));

    expect(await screen.findByText('Deleted personal task "Personal retro notes".')).toBeVisible();
    expect(del).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/personal-tasks\/98$/),
      expect.objectContaining({ params: { user_id: 7 } }),
    );
    await waitFor(() => expect(screen.queryByText('Personal retro notes')).not.toBeInTheDocument());
  });

  it('lets a member drag their own personal task from In review to Done and submit a self-review', async () => {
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
        },
      ],
    });
    await screen.findByText('Member personal review');
    dropTask(97, 'in-review', 'done');
    expect(patch).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog', { name: 'Member personal review' });
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Your review' }),
      'Done cleanly.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('Moved "Member personal review" to Done.')).toBeVisible();
    expect(patch).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/97\/status$/),
      { expected_status: 'in-review', status: 'done', review: 'Done cleanly.' },
      expect.anything(),
    );
  });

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
