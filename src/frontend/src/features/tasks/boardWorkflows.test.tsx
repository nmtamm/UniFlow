import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/services/api';
import type { SprintProposalDraft } from '@/services/api/tasks';
import { renderBoard } from './boardTestUtils';

afterEach(() => vi.restoreAllMocks());

const auth = { headers: { Authorization: 'Bearer board-test-session' } };
const card = (title: string) => screen.findByRole('article', { name: `${title}. Open details` });
const button = (name: string) => screen.getByRole('button', { name });
const modal = (name: string) => within(screen.getByRole('dialog', { name }));
const reworkPath = '/api/tasks/4/rework';
const proposalPath = '/api/projects/1/sprint-proposals';

describe('Request rework', () => {
  it.each(['card', 'Task Detail'])(
    'submits from %s and reloads the linked parent and child',
    async (source) => {
      vi.stubEnv('VITE_TASK_REWORK_API', 'true');
      const user = userEvent.setup();
      const { get, post, patch, rows } = renderBoard();
      const originalPost = post.getMockImplementation()!;
      const originalPatch = patch.getMockImplementation()!;
      const parent = rows.find(({ id }) => id === 4)!;
      post.mockImplementation((url, ...args) => {
        if (new URL(url).pathname !== reworkPath) return originalPost(url, ...args);
        const child = {
          ...parent,
          id: 22,
          title: 'Add mobile coverage',
          status: 'to-do' as const,
          parent_task_id: parent.id,
          due_date: (args[0] as { due_date: string }).due_date,
        };
        rows.push(child);
        return Promise.resolve({ status: 201, data: child });
      });
      patch.mockImplementation((url, ...args) => {
        if (url.endsWith('/tasks/22/status') && (args[0] as { status: string }).status === 'done') {
          parent.status = 'done';
        }
        return originalPatch(url, ...args);
      });

      const parentCard = await card('Review prototype');
      if (source === 'Task Detail') {
        await user.click(within(parentCard).getByRole('heading'));
        await waitFor(() =>
          expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/tasks\/4$/), auth),
        );
      }
      const original = source === 'card' ? within(parentCard) : modal('Review prototype');
      await user.click(original.getByRole('button', { name: 'Request rework' }));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      await waitFor(() =>
        expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/tasks\/4$/), auth),
      );
      const form = modal('Request rework');
      const create = form.getByRole('button', { name: 'Create rework task' });
      expect(create).toBeDisabled();
      await user.type(form.getByLabelText('Reason for rework'), 'Add mobile coverage');
      fireEvent.change(form.getByLabelText('Deadline (optional)'), {
        target: { value: '2026-12-01' },
      });
      await user.click(create);
      expect(await card('Add mobile coverage')).toHaveTextContent('Rework · Parent 4');
      expect(post).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(reworkPath),
        {
          feedback: 'Add mobile coverage',
          due_date: expect.stringMatching(/^2026-12-01T23:59:00[+-]\d{2}:\d{2}$/),
        },
        auth,
      );
      expect(
        within(await card('Review prototype')).queryByRole('button', { name: /Approve/ }),
      ).not.toBeInTheDocument();
      expect(get.mock.calls.filter(([url]) => url.endsWith('/api/tasks/4'))).toHaveLength(2);
      if (source === 'Task Detail') {
        const detail = modal('Review prototype');
        expect(detail.getByText('22: still open')).toBeVisible();
        await user.click(detail.getAllByRole('button', { name: 'Close' })[0]);
      }
      const childAction = (name: string | RegExp) =>
        waitFor(async () =>
          within(await card('Add mobile coverage')).getByRole('button', { name }),
        );
      await user.click(await childAction('Start task'));
      await user.click(await childAction('Send to review'));
      await user.click(await childAction(/Approve/));
      expect(
        await within(screen.getByRole('region', { name: 'Done column' })).findByText(
          'Review prototype',
        ),
      ).toBeVisible();
    },
  );

  it.each(['manager', 'member'] as const)(
    'checks the project role for a %s in All Projects',
    async (role) => {
      vi.stubEnv('VITE_TASK_REWORK_API', 'true');
      const { post } = renderBoard({ role, scope: 'ALL' });
      expect(
        within(await card('My review in second project')).queryByRole('button', {
          name: 'Request rework',
        }),
      ).not.toBeInTheDocument();
      if (role === 'manager') {
        expect(
          within(await card('Review prototype')).getByRole('button', { name: 'Request rework' }),
        ).toBeEnabled();
      } else {
        expect(screen.queryByRole('button', { name: 'Request rework' })).not.toBeInTheDocument();
      }
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('locks while submitting, refreshes on conflict and preserves the reason', async () => {
    vi.stubEnv('VITE_TASK_REWORK_API', 'true');
    const user = userEvent.setup();
    const { get, post, rows } = renderBoard({ legacyTaskApi: true });
    let reject!: (error: Error) => void;
    post.mockImplementation(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        }),
    );
    await user.click(
      within(await card('Review prototype')).getByRole('button', { name: 'Request rework' }),
    );
    const form = modal('Request rework');
    const reason = form.getByLabelText('Reason for rework');
    const create = form.getByRole('button', { name: 'Create rework task' });
    await user.type(reason, 'Keep this feedback');
    await user.click(create);
    expect(reason).toBeDisabled();
    expect(create).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(reason).toBeInTheDocument();
    rows.find(({ id }) => id === 4)!.status = 'done';
    await act(async () => reject(new ApiError('Task already approved.', 409)));
    expect(await form.findByRole('alert')).toHaveTextContent('Task already approved.');
    expect(reason).toHaveValue('Keep this feedback');
    expect(create).toBeDisabled();
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks'))).toHaveLength(
      2,
    );
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(reworkPath),
      {
        feedback: 'Keep this feedback',
        due_date: null,
      },
      auth,
    );
  });
});

describe('New personal task', () => {
  it.each([
    { role: 'manager', scope: 1, project: '1' },
    { role: 'member', scope: 'ALL', project: '2' },
  ] as const)(
    'creates for a $role in scope $scope and hides the card from another user',
    async ({ role, scope, project }) => {
      vi.stubEnv('VITE_TASK_PERSONAL_API', 'true');
      const user = userEvent.setup();
      const { rows, get, post, unmount } = renderBoard({ role, scope });
      post.mockImplementation(async (_, data) => {
        const task = {
          ...rows[0],
          id: 25,
          ...(data as { title: string; description: string; due_date: string }),
          user_id: 7,
          project_id: Number(project),
          status: 'to-do' as const,
          personal: true,
          sprint_id: null,
          purpose_id: null,
        };
        rows.push(task);
        return { status: 201, data: task };
      });
      await screen.findByText('Build project board');
      await user.click(button(role === 'manager' ? 'New project task' : 'New personal task'));
      if (role === 'manager') {
        await user.click(
          modal('Manual Task Assignment').getByRole('button', { name: 'Personal Task' }),
        );
      }
      const form = modal('Personal Task Creation');
      const select = form.getByLabelText('Project');
      expect(form.queryByRole('status')).not.toBeInTheDocument();
      if (scope === 'ALL') {
        expect(select).toHaveValue('');
        expect(
          within(select)
            .getAllByRole('option')
            .map(({ textContent }) => textContent),
        ).toEqual(['Select a project', 'First Project', 'Second Project']);
        expect(form.getByRole('button', { name: 'Add task to board' })).toBeDisabled();
        await user.selectOptions(select, project);
      } else {
        expect(select).toHaveValue(project);
        expect(select).toBeDisabled();
      }
      await user.type(form.getByLabelText('Task title'), 'My private checklist');
      await user.type(form.getByLabelText('Description'), 'Review notes');
      if (role === 'manager') {
        fireEvent.change(form.getByLabelText('Deadline (optional)'), {
          target: { value: '2026-12-05' },
        });
      }
      await user.click(form.getByRole('button', { name: 'Add task to board' }));
      expect(await card('My private checklist')).toHaveTextContent('Personal');
      expect(post).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(`/api/projects/${project}/personal-tasks`),
        {
          title: 'My private checklist',
          description: 'Review notes',
          due_date:
            role === 'manager'
              ? expect.stringMatching(/^2026-12-05T23:59:00[+-]\d{2}:\d{2}$/)
              : null,
        },
        auth,
      );
      expect(
        get.mock.calls.filter(([url]) => url.endsWith(`/api/projects/${project}/tasks`)),
      ).toHaveLength(2);
      unmount();
      vi.restoreAllMocks();
      renderBoard({ scope: 'ALL', memberId: 8, extraTasks: rows.filter(({ id }) => id === 25) });
      await card('Peer task in second project');
      expect(screen.queryByText('My private checklist')).not.toBeInTheDocument();
    },
  );

  it('retains inputs after a failed request and can retry', async () => {
    vi.stubEnv('VITE_TASK_PERSONAL_API', 'true');
    const user = userEvent.setup();
    const { post, get, rows } = renderBoard({ role: 'member', legacyTaskApi: true });
    post
      .mockRejectedValueOnce(new ApiError('The project changed. Try again.', 409))
      .mockResolvedValue({
        status: 201,
        data: { ...rows[1], id: 26, title: 'Keep this title', personal: true },
      });
    await card('Build project board');
    await user.click(button('New personal task'));
    const form = modal('Personal Task Creation');
    await user.type(form.getByLabelText('Task title'), 'Keep this title');
    await user.click(form.getByRole('button', { name: 'Add task to board' }));
    expect(await form.findByRole('alert')).toHaveTextContent('The project changed. Try again.');
    expect(form.getByLabelText('Task title')).toHaveValue('Keep this title');
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks'))).toHaveLength(
      2,
    );
    await user.click(form.getByRole('button', { name: 'Add task to board' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('Sprint proposals', () => {
  const sprint = {
    sprint_key: 'new-1',
    sprint_id: null,
    name: 'Sprint Draft',
    start_date: '2026-12-01',
    end_date: '2026-12-07',
  };
  const draft = { sprints: [sprint], assignments: [{ task_id: 7, sprint_key: sprint.sprint_key }] };

  it('previews, cancels, edits and applies, then previews only the remaining unsprinted tasks', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_API', 'true');
    const user = userEvent.setup();
    const sprints: Array<{ id: number; name: string }> = [];
    const { get, post, rows } = renderBoard({ scope: 'ALL', sprints });
    post.mockImplementation(async (url, data) => {
      const path = new URL(url).pathname;
      if (path === proposalPath) {
        const assignments = rows
          .filter((row) => row.project_id === 1 && row.sprint_id == null && !row.personal)
          .map(({ id }) => ({ task_id: id, sprint_key: null }));
        return { data: { ...draft, proposal_id: 'proposal-1', assignments } };
      }
      if (path === `${proposalPath}/proposal-1/apply`) {
        const changes = data as SprintProposalDraft;
        sprints.push({ id: 12, name: changes.sprints[0].name });
        for (const assignment of changes.assignments) {
          if (assignment.sprint_key)
            rows.find(({ id }) => id === assignment.task_id)!.sprint_id = 12;
        }
        return { status: 204 };
      }
      throw new Error(`Unexpected POST ${url}`);
    });
    await card('Build project board');
    const name = 'Auto-order into sprint';
    const openPreview = async () => {
      await user.click(button(name));
      const form = modal(name);
      expect(
        within(form.getByLabelText('Project')).queryByRole('option', { name: 'Second Project' }),
      ).not.toBeInTheDocument();
      expect(form.getByRole('button', { name: 'Preview sprint proposal' })).toBeDisabled();
      await user.selectOptions(form.getByLabelText('Project'), '1');
      await user.click(form.getByRole('button', { name: 'Preview sprint proposal' }));
      await form.findByRole('button', { name: 'Apply sprint proposal' });
      return form;
    };

    const cancelled = await openPreview();
    await user.click(cancelled.getByRole('button', { name: 'Cancel' }));
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(proposalPath),
      undefined,
      auth,
    );
    expect(
      get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/sprints')),
    ).toHaveLength(1);
    const form = await openPreview();
    expect(form.queryByLabelText('Build project board')).not.toBeInTheDocument();
    await user.clear(form.getByLabelText('New sprint 1 name'));
    await user.type(form.getByLabelText('New sprint 1 name'), 'Release Sprint');
    fireEvent.change(form.getByLabelText('End date'), { target: { value: '2026-12-10' } });
    const assignment = form.getByLabelText('Uncategorized task');
    expect(assignment).toHaveValue('');
    await user.selectOptions(assignment, sprint.sprint_key);
    await user.click(form.getByRole('button', { name: 'Apply sprint proposal' }));
    expect(post).toHaveBeenLastCalledWith(
      expect.stringContaining(`${proposalPath}/proposal-1/apply`),
      { ...draft, sprints: [{ ...sprint, name: 'Release Sprint', end_date: '2026-12-10' }] },
      auth,
    );
    expect(
      await within(await card('Uncategorized task')).findByText('Release Sprint'),
    ).toBeVisible();
    expect(rows.find(({ id }) => id === 2)!.sprint_id).toBe(11);
    expect(
      get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/sprints')),
    ).toHaveLength(2);
    const assign = 'Assign new tasks to sprint';
    await user.click(await screen.findByRole('button', { name: assign }));
    const next = modal(assign);
    await user.selectOptions(next.getByLabelText('Project'), '1');
    await user.click(next.getByRole('button', { name: 'Preview sprint proposal' }));
    expect(await next.findByText('There are no tasks to assign to a sprint.')).toBeVisible();
    expect(next.queryByLabelText('Uncategorized task')).not.toBeInTheDocument();
  });

  it('loads a fresh proposal on 409 and requires a second confirmation', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_API', 'true');
    const user = userEvent.setup();
    const { post, get } = renderBoard();
    post
      .mockResolvedValueOnce({ data: { ...draft, proposal_id: 'old' } })
      .mockRejectedValueOnce(new ApiError('Proposal expired.', 409))
      .mockResolvedValueOnce({
        data: { ...draft, proposal_id: 'fresh', sprints: [{ ...sprint, name: 'Fresh Sprint' }] },
      })
      .mockResolvedValueOnce({ status: 204 });
    await card('Build project board');
    const name = 'Assign new tasks to sprint';
    await user.click(button(name));
    const form = modal(name);
    expect(form.getByLabelText('Project')).toHaveValue('1');
    await user.click(form.getByRole('button', { name: 'Preview sprint proposal' }));
    await user.click(await form.findByRole('button', { name: 'Apply sprint proposal' }));
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Review the new preview before applying.',
    );
    expect(form.getByLabelText('New sprint 1 name')).toHaveValue('Fresh Sprint');
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/projects/1/tasks'))).toHaveLength(2);
    expect(post).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenLastCalledWith(expect.stringContaining(proposalPath), undefined, auth);
    await user.click(form.getByRole('button', { name: 'Apply sprint proposal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).toHaveBeenLastCalledWith(
      expect.stringContaining(`${proposalPath}/fresh/apply`),
      { ...draft, sprints: [{ ...sprint, name: 'Fresh Sprint' }] },
      auth,
    );
  });
});

it('opens the personal preview while rework and sprint proposals are unavailable by default', async () => {
  const user = userEvent.setup();
  const { get, post } = renderBoard({ legacyTaskApi: true });
  await card('Review prototype');
  for (const name of ['Request rework', 'Assign new tasks to sprint']) {
    expect(button(name)).toHaveAttribute('aria-disabled', 'true');
    await user.click(button(name));
  }
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.click(button('New project task'));
  await user.click(modal('Manual Task Assignment').getByRole('button', { name: 'Personal Task' }));
  const form = modal('Personal Task Creation');
  expect(form.getByRole('status')).toHaveTextContent(
    'Preview only. Personal tasks can’t be saved yet.',
  );
  expect(form.getByRole('button', { name: 'Add task to board' })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledWith(expect.stringContaining('/api/7/projects/1/tasks'), auth);
});
