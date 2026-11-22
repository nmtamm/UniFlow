import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBoard } from './boardTestUtils';

afterEach(() => vi.restoreAllMocks());

describe('Task board creation', () => {
  it('creates a project task with selected IDs and a link, then reloads the board', async () => {
    const { get, post } = renderBoard({ legacyTaskApi: true });
    await screen.findByText('Build project board');
    await userEvent.click(await screen.findByRole('button', { name: 'Create task' }));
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
    await userEvent.keyboard('{Enter}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Add acceptance checklist')).toBeVisible();
    expect(
      get.mock.calls.filter(([url]) => url.endsWith('/api/7/projects/1/tasks')).length,
    ).toBeGreaterThanOrEqual(2);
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

  it('lets the manager switch between official and personal using one draft', async () => {
    const user = userEvent.setup();
    renderBoard({ scope: 'ALL' });
    await screen.findByText('Build project board');
    await user.click(await screen.findByRole('button', { name: 'Create task' }));
    const form = within(screen.getByRole('dialog', { name: 'Create task' }));
    const toggle = form.getByRole('checkbox', { name: 'Personal task' });
    const project = form.getByLabelText('Target Project');
    expect(toggle).not.toBeChecked();
    expect(project).toBeEnabled();
    expect(project).toHaveValue('1');
    await user.type(form.getByLabelText('Task title'), 'Shared draft');
    await user.selectOptions(form.getByLabelText('Assignee'), '8');
    await user.click(toggle);
    expect(form.getByLabelText('Task title')).toHaveValue('Shared draft');
    expect(form.getByLabelText('Assignee')).toHaveValue('Alex Nguyen (You)');
    expect(form.getByLabelText('Assignee')).toHaveAttribute('readonly');
    await user.click(toggle);
    expect(form.getByLabelText('Assignee')).toHaveValue('8');
  });

  it('opens the personal form for a member and keeps that mode locked', async () => {
    renderBoard({ role: 'member' });
    await screen.findByText('Build project board');
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    const form = within(screen.getByRole('dialog', { name: 'Create task' }));
    const toggle = form.getByRole('checkbox', { name: 'Personal task' });
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    expect(form.getByLabelText('Target Project')).toBeDisabled();
    expect(form.getByLabelText('Target Project')).toHaveValue('1');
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
      await user.type(form.getByLabelText('Task title'), 'Keep this title');
      await user.type(form.getByLabelText('Description'), 'Keep this description');
      const submit = form.getByRole('button', { name: 'Create task' });
      await user.click(submit);
      expect(form.getByLabelText('Task title')).toBeDisabled();
      expect(toggle).toBeDisabled();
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
      expect(toggle).toBeEnabled();
      expect(submit).toBeEnabled();
    },
  );
});
