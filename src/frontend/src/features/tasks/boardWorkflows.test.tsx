import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';
import { ApiError } from '@/services/api';
import type { SprintProposalDraft } from '@/services/api/tasks';
import { renderBoard } from './boardTestUtils';

afterEach(() => vi.restoreAllMocks());

const auth = { headers: { Authorization: 'Bearer board-test-session' } };
const card = (title: string) => screen.findByRole('article', { name: `${title}. Open details` });
const button = (name: string) => screen.getByRole('button', { name });
const modal = (name: string) => within(screen.getByRole('dialog', { name }));
const createPath = '/api/projects/1/tasks';
const proposalPath = '/api/projects/1/sprint-proposals';

describe('Request rework', () => {
  it.each(['card', 'Task Detail'])(
    'submits from %s via Create a rework task and keeps parent in review until final review',
    async (source) => {
      const user = userEvent.setup();
      const { get, post, rows } = renderBoard();
      const originalPost = post.getMockImplementation()!;
      const parent = rows.find(({ id }) => id === 4)!;
      parent.user_id = 7;
      post.mockImplementation((url, ...args) => {
        if (new URL(url).pathname !== createPath) return originalPost(url, ...args);
        const body = args[0] as {
          title: string;
          description: string;
          due_date: string;
          parent_task_id: number;
          is_rework: boolean;
        };
        const child = {
          ...parent,
          id: 22,
          title: body.title,
          description: body.description,
          status: 'to-do' as const,
          parent_task_id: body.parent_task_id,
          due_date: body.due_date,
        };
        rows.push(child);
        return Promise.resolve({ status: 201, data: child });
      });

      const parentCard = await card('Review prototype');
      if (source === 'card') {
        await user.click(within(parentCard).getByRole('button', { name: 'Review task' }));
      } else {
        await user.click(within(parentCard).getByRole('heading'));
      }
      const detail = modal('Review prototype');
      await waitFor(() =>
        expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/tasks\/4$/), auth),
      );
      await user.click(detail.getByRole('button', { name: 'Rework' }));
      expect(
        detail.queryByText('Opens the Create a rework task form linked to this task.'),
      ).not.toBeInTheDocument();
      const submitRequest = detail.getByRole('button', { name: 'Submit request' });
      expect(submitRequest).toBeDisabled();
      await user.type(detail.getByRole('textbox', { name: 'Your review' }), 'Needs mobile layout.');
      expect(submitRequest).toBeEnabled();
      await user.click(submitRequest);

      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      const form = modal('Create a rework task');
      expect(form.getByText('Rework')).toBeVisible();
      expect(form.getByLabelText('Parent task details')).toHaveTextContent('Parent #4');
      expect(form.getByLabelText(/^Task title/)).toHaveValue('Rework task from task Review prototype');
      expect(form.getByLabelText('Parent Task (if any)')).toBeDisabled();
      expect(form.getByLabelText('Personal task')).not.toBeChecked();
      expect(form.getByLabelText('Personal task')).toBeDisabled();

      const create = form.getByRole('button', { name: 'Create task' });
      expect(create).toBeDisabled();
      await user.type(form.getByLabelText(/^Description/), 'Add mobile coverage');
      fireEvent.change(form.getByLabelText(/^Deadline/), {
        target: { value: '2026-12-01' },
      });
      await user.click(create);

      const childCard = await card('Rework task from task Review prototype');
      expect(childCard).toHaveTextContent('Rework · Parent 4');
      expect(
        within(screen.getByRole('region', { name: 'To do column' })).getByText(
          'Rework task from task Review prototype',
        ),
      ).toBeVisible();
      expect(post).toHaveBeenCalledWith(
        expect.stringContaining(createPath),
        expect.objectContaining({
          title: 'Rework task from task Review prototype',
          description: 'Add mobile coverage',
          parent_task_id: 4,
          personal: false,
          is_rework: true,
        }),
        expect.objectContaining(auth),
      );
      expect(
        within(await card('Review prototype')).queryByRole('button', { name: 'Review task' }),
      ).not.toBeInTheDocument();

      const childAction = (name: string | RegExp) =>
        waitFor(async () =>
          within(await card('Rework task from task Review prototype')).getByRole('button', {
            name,
          }),
        );
      await user.click(await childAction('Start task'));
      await user.click(modal('Start this task?').getByRole('button', { name: 'Move to In progress' }));
      await user.click(await childAction('Send to review'));
      await user.click(modal('Send task to review?').getByRole('button', { name: 'Move to In review' }));
      await user.click(await childAction('Review task'));
      const childDetail = modal('Rework task from task Review prototype');
      await user.type(childDetail.getByRole('textbox', { name: 'Your review' }), 'Child verified.');
      await user.click(childDetail.getByRole('button', { name: 'Submit review' }));

      // Once the last child rework task is Done, the parent automatically moves to Done without requiring a review.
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
      const { post } = renderBoard({ role, scope: 'ALL' });
      expect(
        within(await card('My review in second project')).queryByRole('button', {
          name: 'Review task',
        }),
      ).not.toBeInTheDocument();
      if (role === 'manager') {
        expect(
          within(await card('Review prototype')).getByRole('button', { name: 'Review task' }),
        ).toBeEnabled();
      } else {
        expect(screen.queryByRole('button', { name: 'Review task' })).not.toBeInTheDocument();
      }
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('locks while submitting, refreshes on conflict and preserves the rework description', async () => {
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
      within(await card('Review prototype')).getByRole('button', { name: 'Review task' }),
    );
    const detail = modal('Review prototype');
    await user.click(detail.getByRole('button', { name: 'Rework' }));
    await user.type(detail.getByRole('textbox', { name: 'Your review' }), 'Please fix spacing.');
    await user.click(detail.getByRole('button', { name: 'Submit request' }));

    const form = modal('Create a rework task');
    const description = form.getByLabelText(/^Description/);
    const create = form.getByRole('button', { name: 'Create task' });
    await user.type(description, 'Keep this feedback');
    await user.click(create);
    expect(description).toBeDisabled();
    expect(create).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(description).toBeInTheDocument();
    rows.find(({ id }) => id === 4)!.status = 'done';
    await act(async () => reject(new ApiError('Task already approved.', 409)));
    expect(await form.findByRole('alert')).toHaveTextContent('Task already approved.');
    expect(description).toHaveValue('Keep this feedback');
    expect(create).toBeEnabled();
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks'))).toHaveLength(
      2,
    );
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining(createPath),
      expect.objectContaining({
        description: 'Keep this feedback',
        parent_task_id: 4,
        is_rework: true,
      }),
      expect.objectContaining(auth),
    );
  });

  it('saves the manager review on Submit request and pre-fills it if rework creation is cancelled', async () => {
    const user = userEvent.setup();
    renderBoard({ legacyTaskApi: true });
    await user.click(
      within(await card('Review prototype')).getByRole('button', { name: 'Review task' }),
    );
    const detail = modal('Review prototype');
    await user.click(detail.getByRole('button', { name: 'Rework' }));
    await user.type(
      detail.getByRole('textbox', { name: 'Your review' }),
      'Align cards on tablet.',
    );
    await user.click(detail.getByRole('button', { name: 'Submit request' }));

    const form = modal('Create a rework task');
    await user.click(form.getByRole('button', { name: 'Cancel' }));

    await user.click(
      within(await card('Review prototype')).getByRole('button', { name: 'Review task' }),
    );
    const reopened = modal('Review prototype');
    expect(reopened.getByRole('textbox', { name: 'Your review' })).toHaveValue(
      'Align cards on tablet.',
    );
    expect(reopened.getByRole('button', { name: 'Submit request' })).toBeEnabled();
  });
});

describe('New personal task', () => {
  it.each([
    { role: 'manager', scope: 1, project: '1' },
    { role: 'member', scope: 'ALL', project: '2' },
  ] as const)(
    'creates for a $role in scope $scope and hides the card from another user',
    async ({ role, scope, project }) => {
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
      await user.click(button('Create task'));
      const form = modal('Create task');
      const toggle = form.getByRole('checkbox', { name: 'Personal task' });
      if (role === 'manager') await user.click(toggle);
      expect(toggle).toBeChecked();
      const select = form.getByLabelText(/^Target Project/);
      const projectName = project === '2' ? 'Second Project' : 'First Project';
      if (scope === 'ALL') {
        expect(select).toBeEnabled();
        await user.click(select);
        await user.click(await screen.findByRole('option', { name: projectName }));
      } else {
        expect(select).toHaveTextContent(projectName);
        expect(select).toBeDisabled();
      }
      await user.type(form.getByLabelText(/^Task title/), 'My private checklist');
      await user.type(form.getByLabelText('Description'), 'Review notes');
      await user.click(form.getByRole('button', { name: 'Create task' }));
      if (role === 'manager') {
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(await card('My private checklist')).toHaveTextContent('Personal');
        await user.click(screen.getByLabelText('Filter by member'));
        await user.click(await screen.findByRole('option', { name: 'Alex (you)' }));
      }
      expect(await card('My private checklist')).toHaveTextContent('Personal');
      expect(post).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(`/api/projects/${project}/tasks`),
        expect.objectContaining({
          title: 'My private checklist',
          description: 'Review notes',
          due_date: expect.stringMatching(/T23:59:00[+-]\d{2}:\d{2}$/),
          personal: true,
          user_id: 7,
        }),
        auth,
      );
      expect(
        get.mock.calls.filter(([url]) => url.endsWith(`/api/projects/${project}/tasks`)).length,
      ).toBeGreaterThanOrEqual(2);
      unmount();
      vi.restoreAllMocks();
      renderBoard({ scope: 'ALL', memberId: 8, extraTasks: rows.filter(({ id }) => id === 25) });
      await card('Peer task in second project');
      expect(screen.queryByText('My private checklist')).not.toBeInTheDocument();
    },
  );

  it('retains inputs after a failed request and can retry', async () => {
    const user = userEvent.setup();
    const { post, get, rows } = renderBoard({ role: 'member', legacyTaskApi: true });
    post
      .mockRejectedValueOnce(new ApiError('The project changed. Try again.', 409))
      .mockResolvedValue({
        status: 201,
        data: { ...rows[1], id: 26, title: 'Keep this title', user_id: 7, personal: true },
      });
    await card('Build project board');
    await user.click(button('Create task'));
    const form = modal('Create task');
    await user.type(form.getByLabelText(/^Task title/), 'Keep this title');
    await user.click(form.getByRole('button', { name: 'Create task' }));
    expect(await form.findByRole('alert')).toHaveTextContent('The project changed. Try again.');
    expect(form.getByLabelText(/^Task title/)).toHaveValue('Keep this title');
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks'))).toHaveLength(
      2,
    );
    await user.click(form.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('Manual sprint management', () => {
  it('creates a sprint and purpose, then assigns only selected tasks in a managed project', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'true');
    vi.stubEnv('VITE_TASK_PURPOSE_ASSIGNMENT_API', 'true');
    const user = userEvent.setup();
    const sprints = [{ id: 11, name: 'Sprint 1' }];
    const purposes = [{ id: 21, description: 'Backend' }];
    const { get, post, rows } = renderBoard({ scope: 'ALL', sprints, purposes });
    const unsprinted = rows.find(({ id }) => id === 7)!;
    rows.push(
      { ...unsprinted, id: 27, title: 'Check release build' },
      { ...unsprinted, id: 28, title: 'Leave in backlog' },
      { ...unsprinted, id: 29, title: 'Private checklist', personal: true },
    );
    post.mockImplementation(async (url, payload) => {
      const path = new URL(url).pathname;
      if (path === '/api/projects/1/sprints') {
        const saved = { ...(payload as { name: string }), id: 12, project_id: 1 };
        sprints.push(saved);
        return { status: 201, data: saved };
      }
      if (path === '/api/projects/1/purposes') {
        const saved = { ...(payload as { description: string }), id: 22, project_id: 1 };
        purposes.push(saved);
        return { status: 201, data: saved };
      }
      if (path === '/api/projects/1/sprint-assignments') {
        const input = payload as { sprint_id: number; task_ids: number[] };
        for (const row of rows) {
          if (input.task_ids.includes(row.id)) row.sprint_id = input.sprint_id;
        }
        return { status: 204 };
      }
      if (path === '/api/projects/1/purpose-assignments') {
        const input = payload as { purpose_id: number; task_ids: number[] };
        for (const row of rows) {
          if (input.task_ids.includes(row.id)) row.purpose_id = input.purpose_id;
        }
        return { status: 204 };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    const entry = 'Organize tasks';
    await card('Build project board');
    await user.click(button(entry));
    const project = modal(entry).getByLabelText('Project');
    expect(project).toHaveTextContent('Select a project');
    await user.click(project);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'First Project',
    ]);
    await user.click(await screen.findByRole('option', { name: 'First Project' }));

    const initially = modal(entry);
    expect(
      initially.queryByRole('checkbox', { name: 'Build project board' }),
    ).not.toBeInTheDocument();
    expect(
      initially.queryByRole('checkbox', { name: 'Private checklist' }),
    ).not.toBeInTheDocument();
    // Both halves of the bench share one anatomy, so neither can outgrow the other.
    const bench = initially
      .getByRole('group', { name: 'How to organize' })
      .closest('.organize-bench')!;
    const anatomy = (selector: string) =>
      [...bench.querySelector(selector)!.children].map((node) => node.className.split(' ')[0]);
    expect(anatomy('.organize-pile')).toEqual(['organize-band', 'organize-scroll']);
    expect(anatomy('.organize-targets')).toEqual([
      'organize-band',
      'organize-scroll',
      'organize-target-add',
    ]);
    // The mode switch belongs to the bench it reshapes, not to the axis row above it.
    expect(
      initially.getByRole('group', { name: 'How to organize' }).closest('.organize-bench'),
    ).not.toBeNull();
    expect(initially.getByRole('group', { name: 'Organize tasks by' })).not.toContainElement(
      initially.getByRole('group', { name: 'How to organize' }),
    );
    const manualRow = initially
      .getByRole('checkbox', { name: 'Uncategorized task' })
      .closest('.organize-row')!;
    expect(manualRow.firstElementChild).toHaveAttribute('type', 'checkbox');
    expect(manualRow.children[1]).toHaveClass('organize-row-body');
    await user.click(initially.getByRole('checkbox', { name: 'Uncategorized task' }));
    const search = initially.getByRole('searchbox', { name: 'Search tasks' });
    await user.type(search, 'Release');
    expect(initially.queryByRole('checkbox', { name: 'Leave in backlog' })).not.toBeInTheDocument();
    await user.click(initially.getByRole('button', { name: 'Select all shown' }));
    expect(initially.getByText('2 tasks ticked. Choose where they go.')).toBeVisible();
    expect(initially.getByText('Unsorted')).toBeVisible();
    await user.clear(search);
    expect(initially.getByRole('checkbox', { name: 'Uncategorized task' })).toBeChecked();
    expect(initially.getByRole('checkbox', { name: 'Check release build' })).toBeChecked();
    await user.click(initially.getByRole('radio', { name: /^Sprint 1/ }));
    await user.type(search, '{Enter}');
    expect(post).not.toHaveBeenCalled();
    await user.click(initially.getByRole('button', { name: 'New sprint' }));
    const sprint = modal('New sprint');
    await user.type(sprint.getByLabelText('Sprint name'), 'Release Sprint');
    fireEvent.change(sprint.getByLabelText('Start date'), { target: { value: '2026-12-02' } });
    fireEvent.change(sprint.getByLabelText('End date'), { target: { value: '2026-12-01' } });
    expect(sprint.getByRole('button', { name: 'Create sprint' })).toBeDisabled();
    fireEvent.change(sprint.getByLabelText('End date'), { target: { value: '2026-12-12' } });
    await user.click(sprint.getByRole('button', { name: 'Create sprint' }));
    await screen.findByRole('dialog', { name: entry });
    expect(modal(entry).getByRole('radio', { name: /^Release Sprint/ })).toBeChecked();
    expect(modal(entry).getByRole('checkbox', { name: 'Uncategorized task' })).toBeChecked();

    await user.click(modal(entry).getByRole('button', { name: /^Purposes/ }));
    expect(modal(entry).getByRole('button', { name: 'Suggest with AI' })).toBeVisible();
    expect(
      modal(entry).queryByRole('checkbox', { name: 'Build project board' }),
    ).not.toBeInTheDocument();
    expect(
      modal(entry).queryByRole('checkbox', { name: 'Private checklist' }),
    ).not.toBeInTheDocument();
    expect(modal(entry).getByRole('checkbox', { name: 'Uncategorized task' })).not.toBeChecked();
    await user.click(modal(entry).getByRole('checkbox', { name: 'Uncategorized task' }));
    await user.click(modal(entry).getByRole('button', { name: 'New purpose' }));
    const purpose = modal('New purpose');
    await user.type(purpose.getByRole('textbox', { name: 'Purpose name' }), 'Release validation');
    await user.click(purpose.getByRole('button', { name: 'Create purpose' }));
    await screen.findByRole('dialog', { name: entry });
    expect(modal(entry).getByRole('radio', { name: /^Release validation/ })).toBeChecked();
    await user.click(modal(entry).getByRole('button', { name: /^Sprints/ }));
    expect(modal(entry).getByRole('radio', { name: /^Release Sprint/ })).toBeChecked();
    await user.click(modal(entry).getByRole('button', { name: 'Move to sprint' }));

    expect(
      await within(await card('Uncategorized task')).findByText('Release Sprint'),
    ).toBeVisible();
    await waitFor(() =>
      expect(modal(entry).getByRole('button', { name: 'Move to sprint' })).toBeDisabled(),
    );
    expect(post).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/api/projects/1/sprints'),
      { name: 'Release Sprint', description: '', start_date: '2026-12-02', end_date: '2026-12-12' },
      auth,
    );
    expect(post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/api/projects/1/purposes'),
      { description: 'Release validation' },
      auth,
    );
    expect(post).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('/api/projects/1/sprint-assignments'),
      { task_ids: [7, 27], sprint_id: 12 },
      auth,
    );
    expect(modal(entry).getByRole('checkbox', { name: 'Leave in backlog' })).not.toBeChecked();
    expect(rows.find(({ id }) => id === 28)?.sprint_id).toBeNull();
    expect(
      get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/purposes')),
    ).toHaveLength(2);
    await user.click(modal(entry).getByRole('button', { name: /^Purposes/ }));
    expect(modal(entry).getByRole('checkbox', { name: 'Uncategorized task' })).toBeChecked();
    await user.click(modal(entry).getByRole('button', { name: 'Tag with purpose' }));
    await waitFor(() =>
      expect(modal(entry).getByRole('button', { name: 'Tag with purpose' })).toBeDisabled(),
    );
    expect(post).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining('/api/projects/1/purpose-assignments'),
      { task_ids: [7], purpose_id: 22 },
      auth,
    );
    await user.click(modal(entry).getByRole('button', { name: 'Cancel' }));
    await user.click(button('Purpose'));
    const group = await screen.findByRole('region', { name: 'Release validation' });
    expect(within(group).getByText('Uncategorized task')).toBeVisible();
    expect(within(group).getByText('Release Sprint')).toBeVisible();
    await user.click(button('Create task'));
    const purposeSelect = modal('Create task').getByLabelText('Purpose');
    await user.click(purposeSelect);
    expect(await screen.findByRole('option', { name: 'Release validation' })).toBeInTheDocument();
  });

  it('filters a crowded destination list and keeps both halves the same anatomy', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'true');
    const user = userEvent.setup();
    renderBoard({
      sprints: Array.from({ length: 9 }, (_, index) => ({
        id: 40 + index,
        name: `Iteration ${index + 1}`,
        start_date: index === 2 ? '2026-11-20' : '2026-10-01',
        end_date: index === 2 ? '2026-11-30' : '2026-10-07',
      })),
    });
    const entry = 'Organize tasks';
    await card('Uncategorized task');
    await user.click(button(entry));
    const form = modal(entry);
    expect(form.getAllByRole('radio')).toHaveLength(9);
    // Only the sprint whose window holds today is marked.
    expect(form.getByText('Current')).toBeVisible();

    const filter = form.getByRole('searchbox', { name: 'Filter sprints' });
    await user.type(filter, 'Iteration 7');
    expect(form.getAllByRole('radio')).toHaveLength(1);
    expect(form.getByRole('radio', { name: /^Iteration 7/ })).toBeInTheDocument();

    await user.clear(filter);
    await user.type(filter, 'zzz');
    expect(form.queryByRole('radio')).not.toBeInTheDocument();
    expect(form.getByText('Nothing matches \u201czzz\u201d.')).toBeVisible();
    // Creating a destination stays reachable however long the list is.
    expect(form.getByRole('button', { name: 'New sprint' })).toBeVisible();
  });

  it('offers the destination filter on both axes, however short the list', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'true');
    vi.stubEnv('VITE_TASK_PURPOSE_ASSIGNMENT_API', 'true');
    const user = userEvent.setup();
    renderBoard({
      purposes: [
        { id: 21, description: 'Backend' },
        { id: 22, description: 'Docs' },
      ],
    });
    const entry = 'Organize tasks';
    await card('Uncategorized task');
    await user.click(button(entry));
    const form = modal(entry);
    expect(form.getByRole('searchbox', { name: 'Filter sprints' })).toBeVisible();

    // Purposes carry the same tool row as sprints, so the two axes read the same.
    await user.click(form.getByRole('button', { name: /^Purposes/ }));
    const purposeFilter = await form.findByRole('searchbox', { name: 'Filter purposes' });
    expect(form.getAllByRole('radio')).toHaveLength(2);
    await user.type(purposeFilter, 'Docs');
    expect(form.getByRole('radio', { name: /^Docs/ })).toBeInTheDocument();
    expect(form.queryByRole('radio', { name: /^Backend/ })).not.toBeInTheDocument();
    expect(form.getByRole('button', { name: 'New purpose' })).toBeVisible();
  });

  it('offers no destination filter while the project has none', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'true');
    const user = userEvent.setup();
    renderBoard({ sprints: [] });
    const entry = 'Organize tasks';
    await card('Uncategorized task');
    await user.click(button(entry));
    expect(
      modal(entry).queryByRole('searchbox', { name: 'Filter sprints' }),
    ).not.toBeInTheDocument();
    expect(modal(entry).getByText('No sprints yet.')).toBeVisible();
  });

  it('refreshes the board on conflict and no longer submits a task assigned elsewhere', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'true');
    const user = userEvent.setup();
    const { post, rows } = renderBoard();
    post.mockImplementationOnce(async () => {
      rows.find(({ id }) => id === 7)!.sprint_id = 11;
      throw new ApiError('Task is already in a sprint.', 409);
    });
    await card('Uncategorized task');
    const entry = 'Organize tasks';
    await user.click(button(entry));
    const management = modal(entry);
    await user.click(management.getByRole('radio', { name: /^Sprint 1/ }));
    await user.click(management.getByRole('checkbox', { name: 'Uncategorized task' }));
    await user.click(management.getByRole('button', { name: 'Move to sprint' }));
    expect(await management.findByRole('alert')).toHaveTextContent('Task is already in a sprint.');
    expect(
      management.queryByRole('checkbox', { name: 'Uncategorized task' }),
    ).not.toBeInTheDocument();
    expect(management.getByRole('button', { name: 'Move to sprint' })).toBeDisabled();
    expect(post).toHaveBeenCalledTimes(1);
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
          .map(({ id }) => ({ task_id: id, sprint_key: sprint.sprint_key }));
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
    const name = 'Organize tasks';
    const openPreview = async () => {
      await user.click(button(name));
      const management = modal(name);
      expect(
        within(management.getByLabelText('Project')).queryByRole('option', {
          name: 'Second Project',
        }),
      ).not.toBeInTheDocument();
      await user.click(management.getByRole('button', { name: 'Suggest with AI' }));
      expect(management.getByRole('button', { name: 'Get suggestions' })).toBeDisabled();
      await user.click(management.getByLabelText('Project'));
      await user.click(await screen.findByRole('option', { name: 'First Project' }));
      await management.findByRole('button', { name: 'Apply sprint suggestions' });
      return management;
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
    // A proposed row reads title first and the destination last, the same order a
    // manual row reads, so the two modes line up column for column.
    const proposedRow = assignment.closest('.organize-row')!;
    expect(proposedRow.firstElementChild).toHaveClass('organize-row-body');
    expect(proposedRow.lastElementChild).toHaveClass('organize-row-pick');
    expect(assignment).toHaveValue(sprint.sprint_key);
    await user.selectOptions(assignment, '');
    expect(form.getByRole('button', { name: 'Apply sprint suggestions' })).toBeDisabled();
    await user.click(form.getByRole('button', { name: 'Choose manually' }));
    await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
    expect(post).toHaveBeenCalledTimes(2);
    expect(form.getByLabelText('New sprint 1 name')).toHaveValue('Release Sprint');
    expect(form.getByLabelText('Uncategorized task')).toHaveValue('');
    await user.selectOptions(form.getByLabelText('Uncategorized task'), sprint.sprint_key);
    await user.click(form.getByRole('button', { name: 'Apply sprint suggestions' }));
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
    const assign = 'Organize tasks';
    await user.click(await screen.findByRole('button', { name: assign }));
    const next = modal(assign);
    await user.click(next.getByLabelText('Project'));
    await user.click(await screen.findByRole('option', { name: 'First Project' }));
    await user.click(next.getByRole('button', { name: 'Suggest with AI' }));
    const empty = modal(assign);
    expect(await empty.findByText('There are no tasks to assign to a sprint.')).toBeVisible();
    // Suggest with AI keeps the same two-column bench as Choose manually, so the
    // dialog never collapses to a bare sentence.
    expect(empty.getByRole('heading', { name: 'Suggestions' })).toBeVisible();
    expect(empty.getByRole('heading', { name: /^Sprints in this/ })).toBeVisible();
    expect(empty.queryByLabelText('Uncategorized task')).not.toBeInTheDocument();
    expect(empty.getByRole('button', { name: 'Get suggestions' })).toBeDisabled();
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
    const name = 'Organize tasks';
    await user.click(button(name));
    const management = modal(name);
    expect(management.queryByLabelText('Project')).not.toBeInTheDocument();
    expect(management.getByText('First Project')).toBeVisible();
    await user.click(management.getByRole('button', { name: 'Suggest with AI' }));
    const form = modal(name);
    await user.click(await form.findByRole('button', { name: 'Apply sprint suggestions' }));
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Review the new preview before applying.',
    );
    expect(form.getByLabelText('New sprint 1 name')).toHaveValue('Fresh Sprint');
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/projects/1/tasks'))).toHaveLength(2);
    expect(post).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenLastCalledWith(expect.stringContaining(proposalPath), undefined, auth);
    await user.click(form.getByRole('button', { name: 'Apply sprint suggestions' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).toHaveBeenLastCalledWith(
      expect.stringContaining(`${proposalPath}/fresh/apply`),
      { ...draft, sprints: [{ ...sprint, name: 'Fresh Sprint' }] },
      auth,
    );
  });
});

it('lets a manager edit a purpose proposal and review a fresh one on conflict', async () => {
  vi.stubEnv('VITE_TASK_PURPOSE_PROPOSAL_API', 'true');
  const user = userEvent.setup();
  const proposalPath = '/api/projects/1/purpose-proposals';
  const purposes = [{ id: 21, description: 'Backend' }];
  const { post, rows } = renderBoard({ purposes });
  const definitions = [
    { purpose_key: 'existing-21', purpose_id: 21, description: 'Backend' },
    { purpose_key: 'new-1', purpose_id: null, description: 'QA' },
  ];
  const initial = [{ task_id: 7, purpose_key: 'new-1' }];
  post
    .mockResolvedValueOnce({
      status: 200,
      data: { proposal_id: 'original', purposes: definitions, assignments: initial },
    })
    .mockRejectedValueOnce(new ApiError('The proposal expired.', 409))
    .mockResolvedValueOnce({
      status: 200,
      data: { proposal_id: 'fresh', purposes: definitions, assignments: initial },
    })
    .mockImplementationOnce(async () => {
      purposes.push({ id: 22, description: 'Release QA' });
      rows.find(({ id }) => id === 7)!.purpose_id = 22;
      return { status: 204 };
    });

  await card('Uncategorized task');
  await user.click(button('Organize tasks'));
  const form = modal('Organize tasks');
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
  const taskSelect = await form.findByLabelText('Uncategorized task');
  expect(taskSelect).toHaveValue('new-1');
  expect(rows.find(({ id }) => id === 7)?.purpose_id).toBeNull();
  expect(post).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(proposalPath),
    undefined,
    auth,
  );

  await user.selectOptions(taskSelect, '');
  expect(form.getByRole('button', { name: 'Apply purpose suggestions' })).toBeDisabled();
  await user.selectOptions(taskSelect, 'new-1');
  const name = form.getByLabelText('New purpose 1 name');
  await user.clear(name);
  expect(form.getByRole('button', { name: 'Apply purpose suggestions' })).toBeDisabled();
  await user.type(name, 'Release QA');
  await user.click(form.getByRole('button', { name: /^Sprints/ }));
  expect(form.getByRole('button', { name: 'Choose manually' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  expect(form.getByLabelText('New purpose 1 name')).toHaveValue('Release QA');
  await user.click(form.getByRole('button', { name: 'Apply purpose suggestions' }));

  expect(await form.findByRole('alert')).toHaveTextContent(
    'Review the new preview before applying.',
  );
  expect(form.getByLabelText('Uncategorized task')).toHaveValue('new-1');
  expect(rows.find(({ id }) => id === 7)?.purpose_id).toBeNull();
  expect(form.getByLabelText('New purpose 1 name')).toHaveValue('QA');
  await user.clear(form.getByLabelText('New purpose 1 name'));
  await user.type(form.getByLabelText('New purpose 1 name'), '  Release QA  ');
  await user.click(form.getByRole('button', { name: 'Apply purpose suggestions' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(post).toHaveBeenCalledTimes(4);
  expect(post).toHaveBeenLastCalledWith(
    expect.stringContaining(`${proposalPath}/fresh/apply`),
    {
      purposes: [definitions[0], { ...definitions[1], description: 'Release QA' }],
      assignments: [{ task_id: 7, purpose_key: 'new-1' }],
    },
    auth,
  );
  await user.click(button('Purpose'));
  expect(
    within(await screen.findByRole('region', { name: 'Release QA' })).getByText(
      'Uncategorized task',
    ),
  ).toBeVisible();
});

it('generates new purpose suggestions when the project does not have a label yet', async () => {
  vi.stubEnv('VITE_TASK_PURPOSE_PROPOSAL_API', 'true');
  const user = userEvent.setup();
  const { post } = renderBoard({ purposes: [] });
  post.mockResolvedValueOnce({
    status: 200,
    data: {
      proposal_id: 'first-purpose',
      purposes: [{ purpose_key: 'new-1', purpose_id: null, description: 'Documentation' }],
      assignments: [{ task_id: 7, purpose_key: 'new-1' }],
    },
  });
  await card('Uncategorized task');
  await user.click(button('Organize tasks'));
  const form = modal('Organize tasks');
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
  expect(await form.findByLabelText('New purpose 1 name')).toHaveValue('Documentation');
  expect(form.getByRole('button', { name: 'Apply purpose suggestions' })).toBeEnabled();
  await user.click(form.getByRole('button', { name: 'Cancel' }));
  expect(post).toHaveBeenCalledTimes(1);
});

it('opens previews while sprint writes are disabled via env', async () => {
  vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'false');
  vi.stubEnv('VITE_TASK_PURPOSE_ASSIGNMENT_API', 'false');
  vi.stubEnv('VITE_TASK_SPRINT_API', 'false');
  vi.stubEnv('VITE_TASK_PURPOSE_PROPOSAL_API', 'false');
  const user = userEvent.setup();
  const { get, post } = renderBoard({ legacyTaskApi: true });
  await card('Review prototype');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.click(button('Organize tasks'));
  const management = modal('Organize tasks');
  expect(management.getByRole('status')).toHaveTextContent('Preview only');
  await user.click(management.getByRole('radio', { name: /^Sprint 1/ }));
  await user.click(management.getByRole('checkbox', { name: 'Uncategorized task' }));
  expect(management.getByRole('button', { name: 'Move to sprint' })).toBeDisabled();
  await user.click(management.getByRole('button', { name: 'New sprint' }));
  const sprint = modal('New sprint');
  await user.type(sprint.getByLabelText('Sprint name'), 'Preview sprint');
  expect(sprint.getByRole('button', { name: 'Create sprint' })).toBeDisabled();
  await user.click(sprint.getByRole('button', { name: 'Back' }));
  await user.click(modal('Organize tasks').getByRole('button', { name: /^Purposes/ }));
  await user.click(modal('Organize tasks').getByRole('radio', { name: /^Backend/ }));
  await user.click(modal('Organize tasks').getByRole('checkbox', { name: 'Uncategorized task' }));
  expect(button('Tag with purpose')).toBeDisabled();
  await user.click(button('New purpose'));
  const purpose = modal('New purpose');
  await user.type(purpose.getByRole('textbox', { name: 'Purpose name' }), 'Preview purpose');
  expect(purpose.getByRole('button', { name: 'Create purpose' })).toBeDisabled();
  await user.click(purpose.getByRole('button', { name: 'Back' }));
  await user.click(button('Suggest with AI'));
  expect(button('Get suggestions')).toBeDisabled();
  expect(modal('Organize tasks').getByRole('status')).toHaveTextContent(
    'Automatic purpose assignment is unavailable',
  );
  await user.click(modal('Organize tasks').getByRole('button', { name: /^Sprints/ }));
  await user.click(button('Suggest with AI'));
  const auto = modal('Organize tasks');
  expect(auto.getByRole('button', { name: 'Get suggestions' })).toBeDisabled();
  await user.click(auto.getByRole('button', { name: 'Choose manually' }));
  expect(button('Move to sprint')).toBeDisabled();
  await user.click(modal('Organize tasks').getByRole('button', { name: 'Cancel' }));
  expect(post).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledWith(expect.stringContaining('/api/7/projects/1/tasks'), auth);
});
