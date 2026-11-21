import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBoard } from './boardTestUtils';

afterEach(() => vi.restoreAllMocks());

describe('Task board creation', () => {
  it('creates a project task with selected IDs and a link, then reloads the board', async () => {
    const { get, post } = renderBoard({ legacyTaskApi: true });
    await userEvent.click(await screen.findByRole('button', { name: 'New project task' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Target Project')).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Task title'), 'Add acceptance checklist');
    await userEvent.type(within(dialog).getByLabelText('Description'), 'List review criteria.');
    await userEvent.selectOptions(within(dialog).getByLabelText('Assignee'), '8');
    await userEvent.selectOptions(within(dialog).getByLabelText('Sprint'), '11');
    await userEvent.type(
      within(dialog).getByLabelText('Relevant resources and documents'),
      'https://example.com/spec',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create & Assign Task' }));
    expect(await screen.findByText('Add acceptance checklist')).toBeVisible();
    expect(get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks'))).toHaveLength(
      2,
    );
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/projects/1/tasks'),
      expect.objectContaining({
        description: 'Add acceptance checklist\n\nList review criteria.',
        user_id: 8,
        sprint_id: 11,
        purpose_id: 21,
        resources: ['https://example.com/spec'],
      }),
      expect.anything(),
    );
  });

  it.each(['manager', 'member'] as const)(
    'lets a %s preview without creating a task',
    async (role) => {
      vi.stubEnv('VITE_TASK_PERSONAL_API', 'false');
      const user = userEvent.setup();
      const { post } = renderBoard({ role });
      await screen.findByText('Build project board');
      const createButtons = screen.getAllByRole('button', {
        name: /^New (project|personal) task$/,
      });
      expect(createButtons).toHaveLength(1);
      expect(createButtons[0]).toHaveAccessibleName(
        role === 'manager' ? 'New project task' : 'New personal task',
      );
      await user.click(createButtons[0]);
      if (role === 'manager') {
        const projectForm = within(screen.getByRole('dialog', { name: 'Manual Task Assignment' }));
        await user.click(projectForm.getByRole('button', { name: 'Personal Task' }));
      }
      const form = within(screen.getByRole('dialog', { name: 'Personal Task Creation' }));
      expect(form.getByRole('status')).toHaveTextContent(
        'Preview only. Personal tasks can’t be saved yet.',
      );
      const title = form.getByLabelText('Task title');
      await user.type(title, 'Preview checklist');
      await user.type(form.getByLabelText('Description'), 'Try a few steps');
      expect(title).toHaveValue('Preview checklist');
      expect(form.getByLabelText('Description')).toHaveValue('Try a few steps');
      const submit = form.getByRole('button', { name: 'Add task to board' });
      expect(submit).toBeDisabled();
      await user.click(submit);
      await user.click(title);
      await user.keyboard('{Enter}');
      fireEvent.submit(title.closest('form')!);
      expect(post).not.toHaveBeenCalled();
      await user.click(form.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('Preview checklist')).not.toBeInTheDocument();
    },
  );

  it('switches modes in one dialog and keeps separate drafts and project permissions', async () => {
    vi.stubEnv('VITE_TASK_PERSONAL_API', 'true');
    const user = userEvent.setup();
    renderBoard({ scope: 'ALL' });
    await user.click(await screen.findByRole('button', { name: 'New project task' }));
    expect(screen.queryByRole('button', { name: 'New personal task' })).not.toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'Manual Task Assignment' });
    const form = within(dialog);
    expect(form.getByLabelText('Target Project')).toBeEnabled();
    expect(form.getByLabelText('Target Project')).toHaveValue('1');
    expect(form.queryByRole('option', { name: 'Second Project' })).not.toBeInTheDocument();
    await user.type(form.getByLabelText('Task title'), 'Project draft');
    await user.selectOptions(form.getByLabelText('Assignee'), '8');
    await user.selectOptions(form.getByLabelText('Sprint'), '11');

    await user.click(form.getByRole('button', { name: 'Personal Task' }));
    expect(screen.getByRole('dialog', { name: 'Personal Task Creation' })).toBe(dialog);
    expect(form.getByLabelText('Task title')).toHaveValue('');
    expect(form.getByLabelText('Project')).toHaveValue('');
    expect(form.getByLabelText('Assignee')).toHaveValue('Alex Nguyen (You)');
    expect(form.getByLabelText('Assignee')).toHaveAttribute('readonly');
    expect(form.queryByLabelText('Purpose')).not.toBeInTheDocument();
    expect(form.queryByLabelText('Relevant resources and documents')).not.toBeInTheDocument();
    await user.selectOptions(form.getByLabelText('Project'), '2');
    await user.type(form.getByLabelText('Task title'), 'Personal draft');

    await user.click(form.getByRole('button', { name: 'Project Deliverable' }));
    expect(form.getByLabelText('Task title')).toHaveValue('Project draft');
    expect(form.getByLabelText('Assignee')).toHaveValue('8');
    expect(form.getByLabelText('Sprint')).toHaveValue('11');
    await user.click(form.getByRole('button', { name: 'Personal Task' }));
    expect(form.getByLabelText('Task title')).toHaveValue('Personal draft');
    expect(form.getByLabelText('Project')).toHaveValue('2');
  });

  it('opens straight into the personal form for a member', async () => {
    vi.stubEnv('VITE_TASK_PERSONAL_API', 'true');
    renderBoard({ role: 'member' });
    await screen.findByText('Build project board');
    await userEvent.click(screen.getByRole('button', { name: 'New personal task' }));
    expect(screen.queryByRole('button', { name: 'New project task' })).not.toBeInTheDocument();
    const form = within(screen.getByRole('dialog', { name: 'Personal Task Creation' }));
    expect(form.queryByRole('group', { name: 'Task type' })).not.toBeInTheDocument();
    expect(form.getByLabelText('Project')).toBeDisabled();
    expect(form.getByLabelText('Project')).toHaveValue('1');
  });

  it.each(['project', 'personal'] as const)(
    'locks the %s request and keeps its failed draft',
    async (mode) => {
      vi.stubEnv('VITE_TASK_PERSONAL_API', 'true');
      const user = userEvent.setup();
      const { post } = renderBoard();
      let failRequest!: (error: Error) => void;
      post.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            failRequest = reject;
          }),
      );
      await user.click(await screen.findByRole('button', { name: 'New project task' }));
      const dialog = screen.getByRole('dialog');
      const form = within(dialog);
      const personal = mode === 'personal';
      const activeMode = personal ? 'Personal Task' : 'Project Deliverable';
      const otherMode = personal ? 'Project Deliverable' : 'Personal Task';
      await user.click(form.getByRole('button', { name: activeMode }));
      await user.type(form.getByLabelText('Task title'), 'Keep this title');
      await user.type(form.getByLabelText('Description'), 'Keep this description');
      const submit = form.getByRole('button', {
        name: personal ? 'Add task to board' : 'Create & Assign Task',
      });
      await user.click(submit);
      expect(form.getByLabelText('Task title')).toBeDisabled();
      expect(form.getByRole('button', { name: otherMode })).toBeDisabled();
      expect(form.getByRole('button', { name: 'Close' })).toBeDisabled();
      expect(form.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      expect(submit).toBeDisabled();
      await user.keyboard('{Escape}');
      fireEvent.mouseDown(dialog.parentElement!);
      fireEvent.submit(form.getByLabelText('Task title').closest('form')!);
      expect(post).toHaveBeenCalledTimes(1);
      expect(dialog).toBeInTheDocument();
      failRequest(new Error('Server rejected this task.'));
      expect(await form.findByRole('alert')).toHaveTextContent('Server rejected this task.');
      expect(form.getByLabelText('Task title')).toHaveValue('Keep this title');
      expect(form.getByLabelText('Description')).toHaveValue('Keep this description');
      await user.click(form.getByRole('button', { name: otherMode }));
      expect(form.queryByRole('alert')).not.toBeInTheDocument();
      expect(form.getByLabelText('Task title')).toHaveValue('');
      await user.click(form.getByRole('button', { name: activeMode }));
      expect(form.getByLabelText('Task title')).toHaveValue('Keep this title');
    },
  );
});
