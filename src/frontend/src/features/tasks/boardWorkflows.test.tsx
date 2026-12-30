import { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/services/api';
import type { PurposeProposalDraft } from '@/services/api/tasks';
import { today } from '@/utils/date';
import { dropTask } from './boardDragTestUtils';
import { renderBoard } from './boardTestUtils';
import * as activity from '@/hooks/useAiActivity';

afterEach(() => vi.restoreAllMocks());

const auth = { headers: { Authorization: 'Bearer board-test-session' } };
const card = (title: string) => screen.findByRole('article', { name: `${title}. Open details` });
const button = (name: string) => screen.getByRole('button', { name });
const modal = (name: string) => within(screen.getByRole('dialog', { name }));
const createReworkPath = '/api/7/projects/1/tasks';
const proposalPath = '/api/7/projects/1/sprint-proposals';

describe('Request rework', () => {
  it.each(['drop onto Done', 'Task Detail'])(
    'shows the submitted evaluation from %s and completes the parent after rework',
    async (source) => {
      const user = userEvent.setup();
      const { get, post, patch, rows } = renderBoard();
      const originalPost = post.getMockImplementation()!;
      const originalPatch = patch.getMockImplementation()!;
      const parent = rows.find(({ id }) => id === 4)!;
      parent.user_id = 7;
      post.mockImplementation((url, ...args) => {
        if (new URL(url, 'http://localhost').pathname !== createReworkPath) return originalPost(url, ...args);
        const body = JSON.parse(String((args[0] as FormData).get('task'))) as {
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
        parent.status = 'rework-requested';
        return Promise.resolve({ status: 201, data: child });
      });
      patch.mockImplementation(async (url, ...args) => {
        const response = await originalPatch(url, ...args);
        const payload = args[0] as { status?: string };
        if (new URL(url, 'http://localhost').pathname.endsWith('/tasks/22/status') && payload.status === 'done') {
          parent.status = 'done';
        }
        return response;
      });

      const parentCard = await card('Review prototype');
      if (source === 'drop onto Done') {
        dropTask(4, 'in-review', 'done');
      } else {
        await user.click(within(parentCard).getByRole('heading'));
      }
      const detail = modal('Review prototype');
      await waitFor(() =>
        expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/4$/), auth),
      );
      await user.click(detail.getByRole('button', { name: 'Rework' }));
      expect(
        detail.queryByText('Opens the Create a rework task form linked to this task.'),
      ).not.toBeInTheDocument();
      const submitRequest = detail.getByRole('button', { name: 'Continue to rework' });
      expect(submitRequest).toBeDisabled();
      await user.type(detail.getByRole('textbox', { name: 'Review' }), 'Needs mobile layout.');
      expect(submitRequest).toBeEnabled();
      await user.click(submitRequest);

      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      const form = modal('Create a rework task');
      expect(form.queryByText('Rework')).toBeNull();
      const parentSummary = form.getByLabelText('Parent task details');
      expect(parentSummary).toHaveTextContent('Parent task #4');
      expect(parentSummary).toHaveTextContent('Review prototype');
      expect(within(parentSummary).queryByRole('textbox')).toBeNull();
      const titleField = form.getByLabelText(/^Task title/);
      expect(titleField).toHaveValue('');
      expect(titleField).toHaveAttribute('placeholder', 'e.g. Fix mobile layout');
      const create = form.getByRole('button', { name: 'Create rework task' });
      expect(create).toBeDisabled();
      await user.type(titleField, '   ');
      expect(create).toBeDisabled();
      await user.clear(titleField);
      await user.type(titleField, 'Fix mobile layout');
      expect(create).toBeEnabled();
      expect(form.queryByLabelText(/^Parent Task/)).toBeNull();
      expect(form.queryByLabelText('Personal task')).toBeNull();
      expect(form.getByLabelText(/^Project/)).toHaveAttribute('readonly');
      expect(form.getByLabelText(/^Assignee/)).toHaveAttribute('readonly');
      const toggle = within(parentSummary).getByRole('button');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await user.click(toggle);
      expect(within(parentSummary).getByText('Project')).toBeVisible();
      await user.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(titleField).toHaveValue('Fix mobile layout');

      expect(form.getByLabelText(/^Description/)).toHaveValue('Needs mobile layout.');
      await user.clear(form.getByLabelText(/^Description/));
      expect(create).toBeDisabled();
      expect(create.parentElement).toHaveAccessibleDescription('Enter a rework description.');
      await user.type(form.getByLabelText(/^Description/), 'Add mobile coverage');
      await user.click(create);

      const parentDialog = await screen.findByRole('dialog', { name: 'Review prototype' });
      const evaluation = await within(parentDialog).findByRole('group', {
        name: 'Submitted evaluation',
      });
      expect(within(evaluation).getByText('Rework requested')).toHaveClass('tag-red');
      expect(evaluation).toHaveTextContent('Add mobile coverage');
      expect(within(parentDialog).queryByRole('textbox', { name: 'Review' })).not.toBeInTheDocument();
      await user.keyboard('{Escape}');

      const childCard = await card('Fix mobile layout');
      expect(childCard).toHaveAccessibleDescription('Rework task.');
      expect(childCard).not.toHaveTextContent('Rework · Parent 4');
      expect(screen.queryByRole('article', { name: 'Review prototype. Open details' })).toBeNull();
      expect(
        within(screen.getByRole('region', { name: 'To Do column' })).getByText(
          'Fix mobile layout',
        ),
      ).toBeVisible();
      expect(post).toHaveBeenCalledWith(
        expect.stringContaining(createReworkPath),
        expect.any(FormData),
        expect.objectContaining(auth),
      );
      expect(JSON.parse(String((post.mock.calls[0][1] as FormData).get('task')))).toEqual(
        expect.objectContaining({
          title: 'Fix mobile layout',
          description: 'Add mobile coverage',
          parent_task_id: 4,
          personal: false,
          is_rework: true,
        }),
      );
      dropTask(22, 'to-do', 'on-going');
      await user.click(modal('Start this task?').getByRole('button', { name: 'Move to On Going' }));
      await within(screen.getByRole('region', { name: 'On Going column' })).findByRole('button', {
        name: 'Drag handle for task 22',
      });
      dropTask(22, 'on-going', 'in-review');
      await user.click(
        modal('Send task to review?').getByRole('button', { name: 'Move to In Review' }),
      );
      await within(screen.getByRole('region', { name: 'In Review column' })).findByRole('button', {
        name: 'Drag handle for task 22',
      });
      dropTask(22, 'in-review', 'done');
      const childDetail = modal('Fix mobile layout');
      const parentCardDetail = await childDetail.findByRole('region', { name: 'Parent task details' });
      const expand = within(parentCardDetail).getByRole('button');
      expect(expand).toHaveTextContent('Review prototype');
      expect(expand).toHaveAttribute('aria-expanded', 'false');
      expect(childDetail.queryByText('Parent task')).toBeNull();
      await user.click(expand);
      expect(within(parentCardDetail).getByText('First Project')).toBeVisible();
      await user.click(expand);
      expect(expand).toHaveAttribute('aria-expanded', 'false');
      await user.type(childDetail.getByRole('textbox', { name: 'Review' }), 'Child verified.');
      await user.click(childDetail.getByRole('button', { name: 'Submit review' }));

      // Once the last child rework task is Done, the parent automatically moves to Done without requiring a review.
      expect(
        await within(screen.getByRole('region', { name: 'Done column' })).findByText(
          'Review prototype',
        ),
      ).toBeVisible();
      await user.keyboard('{Escape}');
      await user.click(within(await card('Review prototype')).getByRole('heading'));
      const reopened = await modal('Review prototype').findByRole('group', {
        name: 'Submitted evaluation',
      });
      expect(reopened).toHaveTextContent('Add mobile coverage');
    },
  );

  it.each(['manager', 'member'] as const)(
    'checks the project role for a %s in All Projects',
    async (role) => {
      const { post } = renderBoard({ role, scope: 'ALL' });
      expect(
        within(await card('My review in second project')).queryByTitle('Drag to move card'),
      ).toBeNull();
      if (role === 'manager') {
        expect(
          within(await card('Review prototype')).getByTitle('Drag to move card'),
        ).toBeVisible();
      } else {
        expect(screen.queryByRole('button', { name: 'Drag handle for task 4' })).toBeNull();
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
    await user.click(within(await card('Review prototype')).getByRole('heading'));
    const detail = modal('Review prototype');
    await user.click(detail.getByRole('button', { name: 'Rework' }));
    expect(detail.getByRole('textbox', { name: 'Review' })).toHaveAttribute(
      'placeholder',
      'What needs to change?',
    );
    await user.type(detail.getByRole('textbox', { name: 'Review' }), 'Please fix spacing.');
    await user.click(detail.getByRole('button', { name: 'Continue to rework' }));

    const form = modal('Create a rework task');
    const description = form.getByLabelText(/^Description/);
    const create = form.getByRole('button', { name: 'Create rework task' });
    await user.type(form.getByLabelText(/^Task title/), 'Fix spacing');
    await user.clear(description);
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
      expect.stringContaining(createReworkPath),
      expect.any(FormData),
      expect.objectContaining(auth),
    );
    expect(JSON.parse(String((post.mock.calls[0][1] as FormData).get('task')))).toEqual(
      expect.objectContaining({
        description: 'Keep this feedback',
        parent_task_id: 4,
        is_rework: true,
      }),
    );
  });

  it('saves the manager review on Continue to rework and pre-fills it if rework creation is cancelled', async () => {
    const user = userEvent.setup();
    renderBoard({ legacyTaskApi: true });
    await user.click(within(await card('Review prototype')).getByRole('heading'));
    const detail = modal('Review prototype');
    await user.click(detail.getByRole('button', { name: 'Rework' }));
    await user.type(detail.getByRole('textbox', { name: 'Review' }), 'Align cards on tablet.');
    await user.click(detail.getByRole('button', { name: 'Continue to rework' }));

    const form = modal('Create a rework task');
    await user.click(form.getByRole('button', { name: 'Cancel' }));

    await user.click(within(await card('Review prototype')).getByRole('heading'));
    const reopened = modal('Review prototype');
    expect(reopened.getByRole('textbox', { name: 'Review' })).toHaveValue('Align cards on tablet.');
    expect(reopened.getByRole('button', { name: 'Continue to rework' })).toBeEnabled();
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
          ...JSON.parse(String((data as FormData).get('task'))),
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
        expect.stringContaining(`/api/7/projects/${project}/tasks`),
        expect.any(FormData),
        expect.objectContaining(auth),
      );
      const payload = post.mock.calls[0][1] as FormData;
      expect(JSON.parse(String(payload.get('task')))).toMatchObject({
        title: 'My private checklist',
        description: 'Review notes',
        due_date: expect.stringMatching(/T23:59:00[+-]\d{2}:\d{2}$/),
        personal: true,
        user_id: 7,
      });
      expect(
        get.mock.calls.filter(([url]) => url.endsWith(`/api/7/projects/${project}/tasks`)).length,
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
    // A plain task cannot choose a parent: that is a rework request's job.
    expect(form.queryByLabelText(/^Parent Task/)).toBeNull();
    expect(form.queryByLabelText('Parent task details')).toBeNull();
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
      const path = new URL(url, 'http://localhost').pathname;
      if (path === '/api/7/projects/1/sprints') {
        const saved = { ...(payload as { name: string }), id: 12, project_id: 1 };
        sprints.push(saved);
        return { status: 201, data: saved };
      }
      if (path === '/api/7/projects/1/purposes') {
        const saved = { ...(payload as { description: string }), id: 22, project_id: 1 };
        purposes.push(saved);
        return { status: 201, data: saved };
      }
      if (path === '/api/7/projects/1/sprint-assignments') {
        const input = payload as { sprint_id: number; task_ids: number[] };
        for (const row of rows) {
          if (input.task_ids.includes(row.id)) row.sprint_id = input.sprint_id;
        }
        return { status: 204 };
      }
      if (path === '/api/7/projects/1/purpose-assignments') {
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

    await waitFor(() => expect(rows.find(({ id }) => id === 7)?.sprint_id).toBe(12));
    await waitFor(() =>
      expect(modal(entry).getByRole('button', { name: 'Move to sprint' })).toBeDisabled(),
    );
    expect(post).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/api/7/projects/1/sprints'),
      { name: 'Release Sprint', description: '', start_date: '2026-12-02', end_date: '2026-12-12' },
      auth,
    );
    expect(post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/api/7/projects/1/purposes'),
      { description: 'Release validation' },
      auth,
    );
    expect(post).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('/api/7/projects/1/sprint-assignments'),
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
      expect.stringContaining('/api/7/projects/1/purpose-assignments'),
      { task_ids: [7], purpose_id: 22 },
      auth,
    );
    await user.click(modal(entry).getByRole('button', { name: 'Cancel' }));
    await user.click(button('Purpose'));
    const group = await screen.findByRole('region', { name: 'Release validation' });
    expect(within(group).getByText('Uncategorized task')).toBeVisible();
    await user.click(button('Sprint'));
    const sprintGroup = await screen.findByRole('region', { name: 'Release Sprint' });
    expect(within(sprintGroup).getByText('Uncategorized task')).toBeVisible();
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
        start_date: index === 2 ? today() : '2026-10-01',
        end_date: index === 2 ? today() : '2026-10-07',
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
  it.each(['sprint', 'purpose'] as const)('never renders a missing %s assignment as Task 5', async (kind) => {
    const user = userEvent.setup();
    const { get, rows } = renderBoard();
    rows.find(({ id }) => id === 5)!.personal = true;
    const originalGet = get.getMockImplementation()!;
    const proposal = {
      proposal_id: 'old', revision: 1,
      [`${kind}s`]: [{
        [`${kind}_id`]: 42, [`${kind}_key`]: '42', is_proposed: true,
        description: 'Proposed', name: 'Proposed', start_date: '2026-12-01', end_date: '2026-12-08',
      }],
      assignments: [{ task_id: 5, [`${kind}_key`]: '42' }],
    };
    get.mockImplementation((url, ...args) =>
      url.endsWith(`/${kind}-proposals`)
        ? Promise.resolve({ data: { proposal, remaining_task_count: 1 } })
        : originalGet(url, ...args),
    );
    await card('Uncategorized task');
    await user.click(button('Organize tasks'));
    const form = modal('Organize tasks');
    if (kind === 'purpose') await user.click(form.getByRole('button', { name: /Purposes/ }));
    await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
    expect(await form.findByText(/Some suggested tasks are unavailable/)).toBeVisible();
    expect(form.queryByText('Task 5')).toBeNull();
    expect(form.queryByLabelText('Task 5')).toBeNull();
    expect(button(`Apply ${kind} suggestions`)).toBeDisabled();
  });

  it.each(['sprint', 'purpose'] as const)(
    'can clear the last %s, reassign by numeric ID and apply an empty AI group',
    async (kind) => {
      const user = userEvent.setup();
      const { get, post } = renderBoard();
      const originalGet = get.getMockImplementation()!;
      const path = `/api/7/projects/1/${kind}-proposals`;
      const group = {
        [`${kind}_key`]: '42',
        [`${kind}_id`]: 42,
        is_proposed: true,
        description: 'AI group',
        name: 'AI group',
        start_date: '2026-12-01',
        end_date: '2026-12-07',
      };
      const draft = {
        proposal_id: 'plan',
        revision: 1,
        [`${kind}s`]: [group],
        assignments: [{ task_id: 7, [`${kind}_key`]: '42' }],
      };
      get.mockImplementation((url, ...args) =>
        new URL(url, 'http://localhost').pathname === path
          ? Promise.resolve({ data: { proposal: draft, remaining_task_count: 0 } })
          : originalGet(url, ...args),
      );
      const put = vi.spyOn(axios, 'put').mockImplementation(async (_url, data) => ({
        data: { proposal: { ...draft, ...(data as object) }, remaining_task_count: 1 },
      }));
      post.mockResolvedValue({ status: 200, data: { status: 'persisted' } });
      await card('Uncategorized task');
      await user.click(button('Organize tasks'));
      const form = modal('Organize tasks');
      if (kind === 'purpose') await user.click(form.getByRole('button', { name: /Purposes/ }));
      await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
      const clear = async () => {
        await user.selectOptions(await form.findByLabelText('Uncategorized task'), '');
        const picker = await form.findByLabelText(`Choose ${kind} for Uncategorized task`);
        expect(put).toHaveBeenLastCalledWith(
          expect.stringContaining(path), expect.objectContaining({ assignments: [] }), auth,
        );
        return picker;
      };
      const picker = await clear();
      const id = kind === 'sprint' ? '11' : '21';
      await user.selectOptions(picker, id);
      expect(await form.findByLabelText('Uncategorized task')).toHaveValue(id);
      await clear();
      const apply = form.getByRole('button', { name: `Apply ${kind} suggestions` });
      expect(apply).toBeEnabled();
      await user.click(apply);
      expect(post).toHaveBeenCalledWith(
        expect.stringContaining(`${path}/plan/apply`), { expected_revision: 1 }, auth,
      );
    },
  );

  const sprint = {
    sprint_key: '42',
    sprint_id: 42,
    is_proposed: true,
    name: 'Sprint Draft',
    start_date: '2026-12-01',
    end_date: '2026-12-07',
  };
  const draft = { sprints: [sprint], assignments: [{ task_id: 7, sprint_key: sprint.sprint_key }] };

  it.each(['sprint', 'purpose'] as const)('confirms edits and removal of empty %s groups', async (kind) => {
    const user = userEvent.setup();
    const { get } = renderBoard();
    const originalGet = get.getMockImplementation()!;
    const group = kind === 'sprint' ? sprint : {
      purpose_id: 42, purpose_key: '42', description: 'QA', is_proposed: true,
    };
    const name = kind === 'sprint' ? sprint.name : 'QA';
    const proposal = {
      proposal_id: 'draft', revision: 1, assignments: [],
      [`${kind}s`]: [group, { ...group, [`${kind}_id`]: 90, [`${kind}_key`]: '90',
        name: 'Official', description: 'Official', is_proposed: false }],
    };
    get.mockImplementation((url, ...args) =>
      url.endsWith(`/${kind}-proposals`)
        ? Promise.resolve({ data: { proposal, remaining_task_count: 1 } })
        : originalGet(url, ...args),
    );
    let failEdit!: () => void;
    const put = vi.spyOn(axios, 'put').mockImplementationOnce(() => new Promise((_resolve, reject) => {
      failEdit = () => reject(new Error('offline'));
    }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new ApiError('Changed', 409))
      .mockResolvedValue({ data: { proposal: null, remaining_task_count: 1 } });
    await card('Uncategorized task');
    await user.click(button('Organize tasks'));
    const form = modal('Organize tasks');
    if (kind === 'purpose') await user.click(form.getByRole('button', { name: /Purposes/ }));
    await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
    const edit = await form.findByRole('button', { name: `Edit ${name}` });
    expect(form.queryByRole('button', { name: /Edit Official|Remove Official/ })).toBeNull();
    await user.click(edit);
    await user.click(button(`Update ${kind}`));
    expect(put).not.toHaveBeenCalled();
    await user.click(button(`Edit ${name}`));
    const editor = modal(`Edit ${kind}`);
    const input = editor.getByRole('textbox', { name: /name/i });
    fireEvent.change(input, { target: { value: 'Draft retained' } });
    await user.click(editor.getByRole('button', { name: `Update ${kind}` }));
    expect(editor.getByText(/Saving/)).toBeVisible();
    expect(input).toBeDisabled();
    await act(async () => failEdit());
    expect(await editor.findByRole('alert')).toBeVisible();
    expect(input).toHaveValue('Draft retained');
    await user.click(editor.getByRole('button', { name: 'Back' }));
    const remove = () => user.click(button(`Remove ${name}`));
    await remove();
    expect(modal(`Remove ${kind}?`).queryByText(/will return/)).toBeNull();
    await user.click(button('Cancel'));
    expect(put).toHaveBeenCalledTimes(1);
    await remove();
    await user.click(button(`Remove ${kind}`));
    expect(await modal(`Remove ${kind}?`).findByRole('alert')).toBeVisible();
    await user.click(button(`Remove ${kind}`));
    expect(await screen.findByText(/Review the latest draft/)).toBeVisible();
    await remove();
    await user.click(button(`Remove ${kind}`));
    expect(put).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      [`removed_${kind}_ids`]: [42],
    }), auth);
    expect(button(`Apply ${kind} suggestions`)).toBeDisabled();
  });

  it('keeps the latest selection while saving and reloads on failure', async () => {
    const user = userEvent.setup();
    const { get } = renderBoard();
    const originalGet = get.getMockImplementation()!;
    const proposal = { ...draft, proposal_id: 'plan', revision: 1 };
    get.mockImplementation((url, ...args) =>
      new URL(url, 'http://localhost').pathname === proposalPath
        ? Promise.resolve({ data: { proposal, remaining_task_count: 0 } })
        : originalGet(url, ...args),
    );
    let finish!: () => void;
    const put = vi.spyOn(axios, 'put').mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ data: {
        proposal: { ...proposal, assignments: [], revision: 2 }, remaining_task_count: 1,
      } });
    })).mockRejectedValueOnce(new Error('offline'));
    await card('Uncategorized task');
    await user.click(button('Organize tasks'));
    const form = modal('Organize tasks');
    await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
    await user.selectOptions(await form.findByLabelText('Uncategorized task'), '');
    expect(form.getByText(/Saving/)).toBeVisible();
    expect(form.getByRole('button', { name: 'Edit Sprint Draft' })).toBeDisabled();
    expect(form.getByRole('button', { name: 'Remove Sprint Draft' })).toBeDisabled();
    await user.selectOptions(form.getByLabelText('Choose sprint for Uncategorized task'), '42');
    await user.selectOptions(form.getByLabelText('Uncategorized task'), '11');
    expect(form.getByLabelText('Uncategorized task')).toHaveValue('11');
    const apply = form.getByRole('button', { name: 'Apply sprint suggestions' });
    expect(apply).toBeDisabled();
    expect(form.getByRole('button', { name: 'Choose manually' })).toBeDisabled();
    expect(put).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith(expect.stringContaining(proposalPath), expect.objectContaining({
      expected_proposal: { proposal_id: 'plan', revision: 2 },
      assignments: [{ task_id: 7, sprint_key: '11' }],
    }), auth);
    expect(await form.findByText(/Could not save all changes/)).toBeVisible();
    expect(form.getByLabelText('Uncategorized task')).toHaveValue('42');
    expect(apply).toBeEnabled();
  });

  it('loads saved suggestions, adds remaining tasks on request and preserves preview edits', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_API', 'true');
    const user = userEvent.setup();
    const sprints: Array<{ id: number; name: string }> = [];
    const { get, post, rows } = renderBoard({ scope: 'ALL', sprints });
    rows.find(({ id }) => id === 3)!.sprint_id = null;
    rows.find(({ id }) => id === 5)!.sprint_id = null;
    const originalGet = get.getMockImplementation()!;
    const saved = { ...draft, proposal_id: 'proposal-1', revision: 1 };
    let pending = { proposal: saved as typeof saved | null, remaining_task_count: 2 };
    vi.spyOn(axios, 'put').mockImplementation(async (_url, data) => {
      const changes = data as typeof draft;
      pending = {
        proposal: { ...pending.proposal!, ...changes, revision: pending.proposal!.revision + 1 },
        remaining_task_count: 3 - changes.assignments.length,
      };
      return { data: pending };
    });
    get.mockImplementation((url, ...args) =>
      new URL(url, 'http://localhost').pathname === proposalPath
        ? Promise.resolve({ data: pending })
        : originalGet(url, ...args),
    );
    post.mockImplementation(async (url) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (path === proposalPath) {
        const current = pending.proposal!;
        pending = {
          proposal: {
            ...current,
            assignments: [...current.assignments, { task_id: 3, sprint_key: sprint.sprint_key }],
            revision: current.revision + 1,
          },
          remaining_task_count: 0,
        };
        return { data: pending };
      }
      if (path === `${proposalPath}/proposal-1/apply`) {
        const changes = pending.proposal!;
        sprints.push({ id: 12, name: changes.sprints[0].name });
        for (const assignment of changes.assignments) {
          if (assignment.sprint_key)
            rows.find(({ id }) => id === assignment.task_id)!.sprint_id = 12;
        }
        pending = { proposal: null, remaining_task_count: 0 };
        return { status: 200, data: { status: 'persisted' } };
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
      expect(management.queryByRole('button', { name: 'Get suggestions' })).not.toBeInTheDocument();
      await user.click(management.getByLabelText('Project'));
      await user.click(await screen.findByRole('option', { name: 'First Project' }));
      await management.findByLabelText('Uncategorized task');
      return management;
    };

    const cancelled = await openPreview();
    expect(cancelled.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    await user.click(cancelled.getByRole('button', { name: 'Close' }));
    expect(post).not.toHaveBeenCalled();
    expect(
      get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/sprints')),
    ).toHaveLength(1);
    let form = await openPreview();
    expect(form.queryByLabelText('Build project board')).not.toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Edit Sprint Draft' }));
    const editor = modal('Edit sprint');
    expect(editor.getByLabelText('Sprint name')).toHaveValue('Sprint Draft');
    await user.clear(editor.getByLabelText('Sprint name'));
    await user.type(editor.getByLabelText('Sprint name'), 'Release Sprint');
    await user.type(editor.getByLabelText('Description (optional)'), 'Release coordination');
    fireEvent.change(editor.getByLabelText('End date'), { target: { value: '2026-12-10' } });
    await user.click(editor.getByRole('button', { name: 'Update sprint' }));
    form = modal(name);
    await waitFor(() => expect(form.getByRole('button', { name: 'Edit Release Sprint' })).toBeEnabled());
    const assignment = form.getByLabelText('Uncategorized task');
    // A proposed row reads title first and the destination last, the same order a
    // manual row reads, so the two modes line up column for column.
    const proposedRow = assignment.closest('.organize-row')!;
    expect(proposedRow.firstElementChild).toHaveClass('organize-row-body');
    expect(proposedRow.lastElementChild).toHaveClass('organize-row-pick');
    expect(assignment).toHaveValue(sprint.sprint_key);
    expect(
      within(form.getByRole('region', { name: 'Needs a suggestion' })).getByText('Connect APIs'),
    ).toBeVisible();
    await user.selectOptions(form.getByLabelText('Choose sprint for Set up repository'), sprint.sprint_key);
    expect(await within(form.getByRole('region', { name: 'Pending review' })).findByLabelText('Set up repository'))
      .toHaveValue(sprint.sprint_key);
    expect(post).not.toHaveBeenCalled();
    await user.click(form.getByRole('button', { name: 'Get suggestions' }));
    expect(await form.findByLabelText('Connect APIs')).toHaveValue(sprint.sprint_key);
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(proposalPath),
      { expected_proposal: { proposal_id: 'proposal-1', revision: 3 } },
      auth,
    );
    await user.click(form.getByRole('button', { name: 'Choose manually' }));
    await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
    expect(post).toHaveBeenCalledTimes(1);
    expect(await form.findByRole('button', { name: 'Edit Release Sprint' })).toBeVisible();
    expect(form.getByLabelText('Uncategorized task')).toHaveValue(sprint.sprint_key);
    await user.click(within(form.getByRole('region', { name: 'Pending review' }))
      .getByRole('button', { name: 'Apply sprint suggestions' }));
    expect(post).toHaveBeenLastCalledWith(
      expect.stringContaining(`${proposalPath}/proposal-1/apply`),
      { expected_revision: 4 },
      auth,
    );
    await waitFor(() => expect(rows.find(({ id }) => id === 7)?.sprint_id).toBe(12));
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
    expect(await empty.findByText('No tasks need a suggestion.')).toBeVisible();
    expect(empty.getByRole('heading', { name: /^Pending review/ })).toBeVisible();
    expect(empty.getByRole('heading', { name: /^Sprints in this/ })).toBeVisible();
    expect(empty.queryByLabelText('Uncategorized task')).not.toBeInTheDocument();
    expect(empty.getByRole('button', { name: 'Get suggestions' })).toBeDisabled();
  });

  it('loads a fresh proposal on 409 and requires a second confirmation', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_API', 'true');
    const user = userEvent.setup();
    const { post, get } = renderBoard();
    const originalGet = get.getMockImplementation()!;
    let proposal = { ...draft, proposal_id: 'old', revision: 1 };
    get.mockImplementation((url, ...args) =>
      new URL(url, 'http://localhost').pathname === proposalPath
        ? Promise.resolve({ data: { proposal, remaining_task_count: 0 } })
        : originalGet(url, ...args),
    );
    post
      .mockImplementationOnce(async () => {
        proposal = {
          ...draft,
          proposal_id: 'fresh',
          revision: 2,
          sprints: [{ ...sprint, name: 'Fresh Sprint' }],
        };
        throw new ApiError('Proposal expired.', 409);
      })
      .mockResolvedValueOnce({ status: 200, data: { status: 'persisted' } });
    await card('Build project board');
    const name = 'Organize tasks';
    await user.click(button(name));
    const management = modal(name);
    expect(management.queryByLabelText('Project')).not.toBeInTheDocument();
    expect(management.getByText('First Project')).toBeVisible();
    await user.click(management.getByRole('button', { name: 'Suggest with AI' }));
    const form = modal(name);
    await form.findByLabelText('Uncategorized task');
    await user.click(form.getByRole('button', { name: 'Apply sprint suggestions' }));
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Review the latest draft.',
    );
    expect(form.getByRole('button', { name: 'Edit Fresh Sprint' })).toBeVisible();
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks'))).toHaveLength(2);
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenLastCalledWith(expect.stringContaining(proposalPath), auth);
    await user.click(form.getByRole('button', { name: 'Apply sprint suggestions' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).toHaveBeenLastCalledWith(
      expect.stringContaining(`${proposalPath}/fresh/apply`),
      { expected_revision: 2 },
      auth,
    );
  });
});

it('lets a manager edit a purpose proposal and review a fresh one on conflict', async () => {
  vi.stubEnv('VITE_TASK_PURPOSE_PROPOSAL_API', 'true');
  const user = userEvent.setup();
  const proposalPath = '/api/7/projects/1/purpose-proposals';
  const purposes = [{ id: 21, description: 'Backend' }];
  const { get, post, rows } = renderBoard({ purposes });
  const definitions = [
    { purpose_key: '21', purpose_id: 21, description: 'Backend' },
    { purpose_key: '42', purpose_id: 42, is_proposed: true, description: 'QA' },
  ];
  const initial = [{ task_id: 7, purpose_key: '42' }];
  let proposal: PurposeProposalDraft & { proposal_id: string; revision: number } = {
    proposal_id: 'original',
    revision: 1,
    purposes: definitions,
    assignments: initial,
  };
  const originalGet = get.getMockImplementation()!;
  const readDraft = () => ({ proposal, remaining_task_count: proposal.assignments.length ? 0 : 1 });
  vi.spyOn(axios, 'put').mockImplementation(async (_url, data) => {
    const changes = data as PurposeProposalDraft;
    proposal = { ...proposal, ...changes, revision: proposal.revision + 1 };
    return { data: readDraft() };
  });
  get.mockImplementation((url, ...args) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (path === proposalPath)
      return Promise.resolve({ data: readDraft() });
    if (path.endsWith('/sprint-proposals')) {
      return Promise.resolve({ data: { proposal: null, remaining_task_count: 1 } });
    }
    return originalGet(url, ...args);
  });
  post
    .mockImplementationOnce(async () => {
      proposal = { ...proposal, proposal_id: 'fresh', revision: proposal.revision + 1, purposes: definitions, assignments: initial };
      throw new ApiError('The proposal expired.', 409);
    })
    .mockImplementationOnce(async () => {
      purposes.push({ id: 22, description: 'Release QA' });
      rows.find(({ id }) => id === 7)!.purpose_id = 22;
      return { status: 200, data: { status: 'persisted' } };
    });

  await card('Uncategorized task');
  await user.click(button('Organize tasks'));
  let form = modal('Organize tasks');
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
  const taskSelect = await form.findByLabelText('Uncategorized task');
  expect(taskSelect).toHaveValue('42');
  expect(rows.find(({ id }) => id === 7)?.purpose_id).toBeNull();
  expect(post).not.toHaveBeenCalled();

  await user.selectOptions(taskSelect, '');
  const waiting = within(form.getByRole('region', { name: 'Needs a suggestion' }));
  const review = within(form.getByRole('region', { name: 'Pending review' }));
  await user.selectOptions(await waiting.findByLabelText('Choose purpose for Uncategorized task'), '42');
  expect(await review.findByLabelText('Uncategorized task')).toHaveValue('42');
  await user.click(form.getByRole('button', { name: 'Edit QA' }));
  let editor = modal('Edit purpose');
  expect(editor.getByLabelText('Purpose name')).toHaveValue('QA');
  await user.clear(editor.getByLabelText('Purpose name'));
  expect(editor.getByRole('button', { name: 'Update purpose' })).toBeDisabled();
  await user.type(editor.getByLabelText('Purpose name'), 'Release QA');
  await user.click(editor.getByRole('button', { name: 'Update purpose' }));
  form = modal('Organize tasks');
  await waitFor(() => expect(form.getByRole('button', { name: 'Edit Release QA' })).toBeEnabled());
  await user.click(form.getByRole('button', { name: /^Sprints/ }));
  expect(form.getByRole('button', { name: 'Suggest with AI' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  expect(await form.findByRole('button', { name: 'Edit Release QA' })).toBeVisible();
  await user.click(form.getByRole('button', { name: 'Apply purpose suggestions' }));

  expect(await form.findByRole('alert')).toHaveTextContent(
    'Review the latest draft.',
  );
  expect(form.getByLabelText('Uncategorized task')).toHaveValue('42');
  expect(rows.find(({ id }) => id === 7)?.purpose_id).toBeNull();
  await user.click(form.getByRole('button', { name: 'Edit QA' }));
  editor = modal('Edit purpose');
  await user.clear(editor.getByLabelText('Purpose name'));
  await user.type(editor.getByLabelText('Purpose name'), '  Release QA  ');
  await user.click(editor.getByRole('button', { name: 'Update purpose' }));
  form = modal('Organize tasks');
  await waitFor(() => expect(form.getByRole('button', { name: 'Apply purpose suggestions' })).toBeEnabled());
  await user.click(form.getByRole('button', { name: 'Apply purpose suggestions' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(post).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenLastCalledWith(
    expect.stringContaining(`${proposalPath}/fresh/apply`),
    { expected_revision: 6 },
    auth,
  );
  await user.click(button('Purpose'));
  expect(
    within(await screen.findByRole('region', { name: 'Release QA' })).getByText(
      'Uncategorized task',
    ),
  ).toBeVisible();
});

it('locks suggestions after reload and reloads the proposal when generation ends', async () => {
  vi.stubEnv('VITE_TASK_PURPOSE_PROPOSAL_API', 'true');
  const user = userEvent.setup();
  const hook = vi.spyOn(activity, 'useAiActivity');
  let finish!: () => void;
  hook.mockImplementation(function useMockActivity(projectId, kind) {
    const [running, setRunning] = useState(true);
    finish = () => setRunning(false);
    return {
      checking: false,
      job: running && projectId === 1 && kind === 'purpose'
        ? { projectId, kind, mode: null, cycleId: null, targetId: null } : undefined,
    };
  });
  const { get, post } = renderBoard({ purposes: [] });
  const originalGet = get.getMockImplementation()!;
  const load = vi.fn(async () => ({ data: { proposal: null, remaining_task_count: 1 } }));
  get.mockImplementation((url, ...args) =>
    url.endsWith('/purpose-proposals') ? load() : originalGet(url, ...args),
  );
  await card('Uncategorized task');
  await user.click(button('Organize tasks'));
  const form = modal('Organize tasks');
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
  const generate = button('Get suggestions');
  expect(generate).toBeDisabled();
  expect(generate.querySelector('.spin')).toBeTruthy();
  await user.click(generate);
  expect(post).not.toHaveBeenCalled();
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  act(() => finish());
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(button('Get suggestions')).toBeEnabled());
});

it('can remove the only proposed purpose and leave its tasks unassigned', async () => {
  vi.stubEnv('VITE_TASK_PURPOSE_PROPOSAL_API', 'true');
  const user = userEvent.setup();
  const { get, post } = renderBoard({ purposes: [] });
  const originalGet = get.getMockImplementation()!;
  get.mockImplementation((url, ...args) =>
    url.endsWith('/purpose-proposals')
      ? Promise.resolve({ data: { proposal: null, remaining_task_count: 1 } })
      : originalGet(url, ...args),
  );
  post.mockResolvedValueOnce({
    status: 200,
    data: {
      proposal: {
        proposal_id: 'first-purpose',
        revision: 1,
        purposes: [{ purpose_key: '42', purpose_id: 42, is_proposed: true, description: 'Documentation' }],
        assignments: [{ task_id: 7, purpose_key: '42' }],
      },
      remaining_task_count: 0,
    },
  });
  const put = vi.spyOn(axios, 'put').mockResolvedValue({
    data: {
      proposal: { proposal_id: 'first-purpose', revision: 2, purposes: [], assignments: [] },
      remaining_task_count: 1,
    },
  });
  await card('Uncategorized task');
  await user.click(button('Organize tasks'));
  const form = modal('Organize tasks');
  await user.click(form.getByRole('button', { name: /^Purposes/ }));
  await user.click(form.getByRole('button', { name: 'Suggest with AI' }));
  await waitFor(() => expect(form.getByRole('button', { name: 'Get suggestions' })).toBeEnabled());
  await user.click(form.getByRole('button', { name: 'Get suggestions' }));
  await user.click(await form.findByRole('button', { name: 'Remove Documentation' }));
  const confirmation = modal('Remove purpose?');
  expect(confirmation.getByText(/1 task will return/)).toBeVisible();
  await user.click(confirmation.getByRole('button', { name: 'Remove purpose' }));
  const updated = modal('Organize tasks');
  const waiting = within(updated.getByRole('region', { name: 'Needs a suggestion' }));
  expect(await waiting.findByText('Uncategorized task')).toBeVisible();
  expect(updated.queryByRole('button', { name: 'Edit Documentation' })).not.toBeInTheDocument();
  expect(put).toHaveBeenLastCalledWith(
    expect.stringContaining('/purpose-proposals'),
    { expected_proposal: { proposal_id: 'first-purpose', revision: 1 }, removed_purpose_ids: [42], purposes: [], assignments: [] },
    auth,
  );
});
it('shakes for a forbidden drag without opening details', async () => {
  renderBoard();
  const blocked = await card('Device rollout');
  const animate = vi.fn(() => ({} as Animation));
  blocked.animate = animate;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const pointer = (type: string, x: number) => fireEvent(blocked, Object.assign(new Event(type, { bubbles: true }), { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: 0 }));
  pointer('pointerdown', 0);
  pointer('pointermove', 4);
  expect(animate).not.toHaveBeenCalled();
  pointer('pointermove', 12);
  expect(animate).toHaveBeenCalledTimes(1);
  pointer('pointerup', 12);
  fireEvent.click(blocked);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(blocked);
  expect(await screen.findByRole('dialog', { name: 'Device rollout' })).toBeInTheDocument();
  vi.unstubAllGlobals();
});

it('shakes when attempting to drag a task in the Done column without opening details', async () => {
  renderBoard();
  const doneCard = await card('Set up repository');
  const animate = vi.fn(() => ({} as Animation));
  doneCard.animate = animate;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const pointer = (type: string, x: number) =>
    fireEvent(
      doneCard,
      Object.assign(new Event(type, { bubbles: true }), {
        pointerId: 2,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: 0,
      }),
    );
  pointer('pointerdown', 0);
  pointer('pointermove', 12);
  expect(animate).toHaveBeenCalledTimes(1);
  pointer('pointerup', 12);
  fireEvent.click(doneCard);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(doneCard);
  expect(await screen.findByRole('dialog', { name: 'Set up repository' })).toBeInTheDocument();
  vi.unstubAllGlobals();
});
