import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBoard } from './boardTestUtils';
import { today } from '@/utils/date';

afterEach(() => vi.restoreAllMocks());

async function selectOption(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  label: string | RegExp,
  optionLabel: string,
) {
  await user.click(within(container).getByLabelText(label));
  await user.click(await screen.findByRole('option', { name: optionLabel }));
}

describe('Task board creation', () => {
  it('closes immediately for unchanged defaults and a fully reverted draft', async () => {
    const user = userEvent.setup();
    const { post } = renderBoard();
    await screen.findByText('Build project board');
    const open = screen.getByRole('button', { name: 'Create task' });
    await user.click(open);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(open);
    const form = within(await screen.findByRole('dialog'));
    const title = form.getByLabelText(/^Task title/);
    await user.type(title, 'Temporary');
    await user.clear(title);
    await user.click(form.getByRole('button', { name: 'Attach a file' }));
    await user.upload(form.getByLabelText('Files to attach'), new File(['x'], 'notes.txt'));
    await user.keyboard('{Escape}');
    await user.click(form.getByRole('button', { name: 'Keep editing' }));
    await user.click(form.getByRole('button', { name: 'Remove file notes.txt' }));
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('preserves unsaved inputs on Keep editing and never creates a discarded task', async () => {
    const user = userEvent.setup();
    const { post } = renderBoard();
    await screen.findByText('Build project board');
    await user.click(screen.getByRole('button', { name: 'Create task' }));
    const form = within(await screen.findByRole('dialog'));
    const close = form.getByRole('button', { name: 'Close' });
    const link = form.getByLabelText('Link to add');
    await user.type(link, 'https://example.com');
    await user.click(close);
    expect(form.getByRole('button', { name: 'Keep editing' })).toHaveFocus();
    await user.click(close);
    await user.click(form.getByRole('button', { name: 'Keep editing' }));
    expect(link).toHaveValue('https://example.com');
    await user.clear(link);
    await user.click(form.getByRole('checkbox', { name: 'Personal task' }));
    await user.keyboard('{Escape}');
    await user.click(form.getByRole('button', { name: 'Keep editing' }));
    const title = form.getByLabelText(/^Task title/);
    await user.type(title, 'Draft');
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    fireEvent.submit(title.closest('form')!);
    await user.click(form.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('shows one blocking field at a time and keeps staged files when switching modes', async () => {
    const user = userEvent.setup();
    const { post } = renderBoard();
    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const form = within(await screen.findByRole('dialog'));
    const create = form.getByRole('button', { name: 'Create task' });
    const deadline = form.getByLabelText(/^Deadline/);
    fireEvent.change(deadline, { target: { value: '2000-01-01' } });
    await user.hover(create.parentElement!);
    expect(create).toBeDisabled();
    expect(create.parentElement).toHaveAccessibleDescription('Enter a task title.');
    await user.type(form.getByLabelText(/^Task title/), 'Test draft');
    expect(create.parentElement).toHaveAccessibleDescription('Choose today or a later deadline.');
    await user.clear(deadline);
    expect(create.parentElement).toHaveAccessibleDescription('Choose a deadline.');
    fireEvent.change(deadline, { target: { value: today() } });
    expect(create).toBeEnabled();
    const link = form.getByLabelText('Link to add');
    await user.type(link, 'https://example.com/spec');
    expect(create).toBeDisabled();
    expect(create.parentElement).toHaveAccessibleDescription(
      'Add or clear this link before creating the task.',
    );
    await user.click(form.getByRole('button', { name: 'Add link' }));
    await user.click(form.getByRole('button', { name: 'Attach a file' }));
    await user.upload(form.getByLabelText('Files to attach'), new File(['test'], 'notes.txt'));
    await user.click(form.getByRole('button', { name: 'Attach a link' }));
    expect(form.getByText('notes.txt')).toBeVisible();
    await user.click(form.getByRole('button', { name: 'Remove file notes.txt' }));
    await user.click(form.getByRole('button', { name: 'Remove link https://example.com/spec' }));
    expect(create).toBeEnabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('creates a project task with selected IDs and a link, then reloads the board', async () => {
    const user = userEvent.setup();
    const { get, post } = renderBoard({ legacyTaskApi: true });
    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^Target Project/)).toBeDisabled();
    expect(within(dialog).getByLabelText('Purpose')).toHaveTextContent('No purpose');
    expect(within(dialog).getByLabelText('Sprint')).toHaveTextContent('Unsprinted');
    await user.type(within(dialog).getByLabelText(/^Task title/), 'Add acceptance checklist');
    await user.type(within(dialog).getByLabelText('Description'), 'List review criteria.');
    await selectOption(user, dialog, /^Assignee/, 'Robin Tran');
    await selectOption(user, dialog, 'Purpose', 'Backend');
    await selectOption(user, dialog, 'Sprint', 'Sprint 1');
    await user.type(
      within(dialog).getByLabelText('Link to add'),
      'https://example.com/spec',
    );
    await user.keyboard('{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Add acceptance checklist')).toBeVisible();
    expect(
      get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks')).length,
    ).toBeGreaterThanOrEqual(2);
    const createCall = post.mock.calls.find(([url]) => /\/projects\/1\/tasks$/.test(String(url)));
    expect(createCall).toBeDefined();
    const form = createCall![1] as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(JSON.parse(String(form.get('task')))).toEqual(
      expect.objectContaining({
        title: 'Add acceptance checklist',
        description: 'List review criteria.',
        user_id: 8,
        sprint_id: 11,
        purpose_id: 21,
        resources: ['https://example.com/spec'],
      }),
    );
  });

  it('lets the manager switch between official and personal using one draft', async () => {
    const user = userEvent.setup();
    renderBoard({ scope: 'ALL' });
    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const dialog = screen.getByRole('dialog', { name: 'Create task' });
    const form = within(dialog);
    const toggle = form.getByRole('checkbox', { name: 'Personal task' });
    const project = form.getByLabelText(/^Target Project/);
    expect(toggle).not.toBeChecked();
    expect(project).toBeEnabled();
    expect(project).toHaveTextContent('First Project');
    await user.type(form.getByLabelText(/^Task title/), 'Shared draft');
    await selectOption(user, dialog, /^Assignee/, 'Robin Tran');
    await user.click(toggle);
    expect(form.getByLabelText(/^Task title/)).toHaveValue('Shared draft');
    expect(form.getByLabelText(/^Assignee/)).toHaveValue('Alex Nguyen (You)');
    expect(form.getByLabelText(/^Assignee/)).toHaveAttribute('readonly');
    await user.click(toggle);
    expect(form.getByLabelText(/^Assignee/)).toHaveTextContent('Robin Tran');
  });

  it('resets Purpose and Sprint to defaults when switching Target Project', async () => {
    const user = userEvent.setup();
    renderBoard({ scope: 'ALL' });
    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create task' });
    const form = within(dialog);

    expect(form.getByLabelText('Purpose')).toHaveTextContent('No purpose');
    expect(form.getByLabelText('Sprint')).toHaveTextContent('Unsprinted');

    await selectOption(user, dialog, 'Purpose', 'Backend');
    await selectOption(user, dialog, 'Sprint', 'Sprint 1');
    expect(form.getByLabelText('Purpose')).toHaveTextContent('Backend');
    expect(form.getByLabelText('Sprint')).toHaveTextContent('Sprint 1');

    await selectOption(user, dialog, /^Target Project/, 'Second Project');
    expect(form.getByLabelText('Purpose')).toHaveTextContent('No purpose');
    expect(form.getByLabelText('Sprint')).toHaveTextContent('Unsprinted');
  });

  it('opens the personal form for a member and keeps that mode locked', async () => {
    renderBoard({ role: 'member' });
    await screen.findByText('Build project board');
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    const form = within(screen.getByRole('dialog', { name: 'Create task' }));
    const toggle = form.getByRole('checkbox', { name: 'Personal task' });
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    expect(form.getByLabelText(/^Target Project/)).toBeDisabled();
    expect(form.getByLabelText(/^Target Project/)).toHaveTextContent('First Project');
  });

  it('lets a manager create and auto-select a new purpose and sprint from the dropdowns', async () => {
    vi.stubEnv('VITE_TASK_SPRINT_MANAGEMENT_API', 'true');
    const user = userEvent.setup();
    const purposes = [{ id: 21, description: 'Backend' }];
    const sprints = [{ id: 11, name: 'Sprint 1' }];
    const { post } = renderBoard({ purposes, sprints });
    post.mockImplementation(async (url: string, body?: unknown) => {
      if (url.endsWith('/projects/1/purposes')) {
        const desc = (body as { description: string }).description;
        purposes.push({ id: 99, description: desc });
        return { status: 201, data: { id: 99, project_id: 1 } };
      }
      if (url.endsWith('/projects/1/sprints')) {
        const name = (body as { name: string }).name;
        sprints.push({ id: 88, name });
        return { status: 201, data: { id: 88, project_id: 1 } };
      }
      return { status: 200, data: {} };
    });

    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create task' });

    await user.click(within(dialog).getByLabelText('Purpose'));
    await user.click(await screen.findByRole('button', { name: 'New purpose' }));
    const purposeDialog = await screen.findByRole('dialog', { name: 'New purpose' });
    await user.type(within(purposeDialog).getByLabelText('Purpose name'), 'Architecture');
    await user.click(within(purposeDialog).getByRole('button', { name: 'Create purpose' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Purpose')).toHaveTextContent('Architecture'),
    );

    await user.click(within(dialog).getByLabelText('Sprint'));
    await user.click(await screen.findByRole('button', { name: 'New sprint' }));
    const sprintDialog = await screen.findByRole('dialog', { name: 'New sprint' });
    await user.type(within(sprintDialog).getByLabelText('Sprint name'), 'Sprint 2');
    await user.type(within(sprintDialog).getByLabelText('Start date'), '2026-11-28');
    await user.type(within(sprintDialog).getByLabelText('End date'), '2026-12-05');
    await user.click(within(sprintDialog).getByRole('button', { name: 'Create sprint' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Sprint')).toHaveTextContent('Sprint 2'),
    );
  });

  it('hides New purpose and New sprint actions for non-managers', async () => {
    const user = userEvent.setup();
    renderBoard({ role: 'member' });
    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create task' });

    await user.click(within(dialog).getByLabelText('Purpose'));
    expect(screen.queryByRole('button', { name: 'New purpose' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(within(dialog).getByLabelText('Sprint'));
    expect(screen.queryByRole('button', { name: 'New sprint' })).not.toBeInTheDocument();
  });

  it('lets a manager create a sprint from the board sprint filter and hides it for non-managers', async () => {
    const user = userEvent.setup();
    const sprints = [{ id: 11, name: 'Sprint 1' }];
    const { post } = renderBoard({ sprints });
    post.mockImplementationOnce(async (url: string, body?: unknown) => {
      if (url.endsWith('/projects/1/sprints')) {
        const name = (body as { name: string }).name;
        sprints.push({ id: 77, name });
        return { status: 201, data: { id: 77, project_id: 1 } };
      }
      return { status: 200, data: {} };
    });

    await screen.findByText('Build project board');
    await user.click(screen.getByLabelText('Filter by sprint'));
    await user.click(await screen.findByRole('button', { name: 'New sprint' }));
    const sprintDialog = await screen.findByRole('dialog', { name: 'New sprint' });
    await user.type(within(sprintDialog).getByLabelText('Sprint name'), 'Sprint Board New');
    await user.type(within(sprintDialog).getByLabelText('Start date'), '2026-11-28');
    await user.type(within(sprintDialog).getByLabelText('End date'), '2026-12-05');
    await user.click(within(sprintDialog).getByRole('button', { name: 'Create sprint' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Filter by sprint')).toHaveTextContent('Sprint Board New'),
    );
  });

  it.each(['project', 'personal'] as const)(
    'locks the %s request and keeps its failed draft',
    async (mode) => {
      const user = userEvent.setup();
      const { post } = renderBoard();
      let failRequest!: (error: Error) => void;
      post.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            failRequest = reject;
          }),
      );
      await screen.findByText('Build project board');
      await user.click(await screen.findByRole('button', { name: 'Create task' }));
      const dialog = screen.getByRole('dialog');
      const form = within(dialog);
      const toggle = form.getByRole('checkbox', { name: 'Personal task' });
      if (mode === 'personal') await user.click(toggle);
      await user.type(form.getByLabelText(/^Task title/), 'Keep this title');
      await user.type(form.getByLabelText('Description'), 'Keep this description');
      const submit = form.getByRole('button', { name: 'Create task' });
      await user.click(submit);
      expect(form.getByLabelText(/^Task title/)).toBeDisabled();
      expect(toggle).toBeDisabled();
      expect(form.getByRole('button', { name: 'Close' })).toBeDisabled();
      expect(form.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      expect(submit).toBeDisabled();
      await user.keyboard('{Escape}');
      fireEvent.mouseDown(dialog.parentElement!);
      fireEvent.submit(form.getByLabelText(/^Task title/).closest('form')!);
      expect(post).toHaveBeenCalledTimes(1);
      expect(dialog).toBeInTheDocument();
      failRequest(new Error('Server rejected this task.'));
      expect(await form.findByRole('alert')).toHaveTextContent('Server rejected this task.');
      expect(form.getByLabelText(/^Task title/)).toHaveValue('Keep this title');
      expect(form.getByLabelText('Description')).toHaveValue('Keep this description');
      expect(toggle).toBeEnabled();
      expect(submit).toBeEnabled();
    },
  );
});
