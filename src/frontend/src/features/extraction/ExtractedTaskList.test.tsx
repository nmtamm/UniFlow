import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { api } from '@/services/api';
import { renderApp } from '@/test/renderApp';

describe('ExtractedTaskList editing', () => {
  it('disables Assignee and Deadline until Edit is clicked, then saves all fields', async () => {
    renderApp('/extraction', 'manager');

    const taskTitle = 'Review interactive prototype HTML draft';
    const assigneeSelect = await screen.findByRole('combobox', {
      name: new RegExp(`Assignee for ${taskTitle}`, 'i'),
    });
    const dateBtn = screen.getByRole('button', {
      name: new RegExp(`Due date for ${taskTitle}`, 'i'),
    });

    // Before clicking Edit, Assignee and Deadline must be disabled
    expect(assigneeSelect).toBeDisabled();
    expect(dateBtn).toBeDisabled();

    // Find and click the Edit button
    const editBtn = screen.getByRole('button', {
      name: new RegExp(`Edit ${taskTitle}`, 'i'),
    });
    await userEvent.click(editBtn);

    // Form inputs appear and Assignee/Deadline become enabled
    const titleInput = screen.getByLabelText(new RegExp(`Edit title for ${taskTitle}`, 'i'));
    const descInput = screen.getByLabelText(new RegExp(`Edit description for ${taskTitle}`, 'i'));

    expect(titleInput).toHaveValue(taskTitle);
    expect(assigneeSelect).toBeEnabled();
    expect(dateBtn).toBeEnabled();

    // Modify title, description, assignee, and deadline
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Review prototype v2 and responsive grid');
    await userEvent.clear(descInput);
    await userEvent.type(descInput, 'Ensure mobile breakpoints work correctly across all screens.');

    // Select a different assignee (Minh Tam: u_tam)
    await userEvent.selectOptions(assigneeSelect, 'u_tam');

    // Change due date
    const dateNativeInput = dateBtn.parentElement?.querySelector('input[type="date"]');
    expect(dateNativeInput).not.toBeNull();
    fireEvent.change(dateNativeInput!, { target: { value: '2026-10-31' } });

    // Save changes
    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    await userEvent.click(saveBtn);

    // Verify toast and updated view
    expect(
      await screen.findByText(/Saved changes to "Review prototype v2 and responsive grid"\./i),
    ).toBeInTheDocument();
    expect(await screen.findByText('Review prototype v2 and responsive grid')).toBeInTheDocument();
    expect(
      screen.getByText('Ensure mobile breakpoints work correctly across all screens.'),
    ).toBeInTheDocument();

    // Assignee and Deadline are locked/disabled again after saving
    expect(assigneeSelect).toBeDisabled();
    expect(assigneeSelect).toHaveValue('u_tam');
    expect(dateBtn).toBeDisabled();

    // Verify the API data is actually updated
    const tasks = await api.extraction.listExtractedTasks();
    const updated = tasks.find((t) => t.id === 'ext-2');
    expect(updated?.title).toBe('Review prototype v2 and responsive grid');
    expect(updated?.description).toBe(
      'Ensure mobile breakpoints work correctly across all screens.',
    );
    expect(updated?.assigneeId).toBe('u_tam');
    expect(updated?.dueDate).toBe('2026-10-31');
  });

  it('reverts all fields (including Assignee and Deadline) when cancel is clicked', async () => {
    renderApp('/extraction', 'manager');

    const taskTitle = 'Write User Interview section in PA0 report';
    const assigneeSelect = await screen.findByRole('combobox', {
      name: new RegExp(`Assignee for ${taskTitle}`, 'i'),
    });
    const dateBtn = screen.getByRole('button', {
      name: new RegExp(`Due date for ${taskTitle}`, 'i'),
    });

    const originalAssignee = (assigneeSelect as HTMLSelectElement).value;

    expect(assigneeSelect).toBeDisabled();
    expect(dateBtn).toBeDisabled();

    const editBtn = screen.getByRole('button', {
      name: new RegExp(`Edit ${taskTitle}`, 'i'),
    });
    await userEvent.click(editBtn);

    const titleInput = screen.getByLabelText(new RegExp(`Edit title for ${taskTitle}`, 'i'));
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Something else entirely');

    // Change assignee and date while editing
    await userEvent.selectOptions(assigneeSelect, 'u_anh');
    const dateNativeInput = dateBtn.parentElement?.querySelector('input[type="date"]');
    fireEvent.change(dateNativeInput!, { target: { value: '2026-11-20' } });

    // Cancel edit
    const cancelBtn = screen.getByRole('button', { name: /^Cancel$/i });
    await userEvent.click(cancelBtn);

    // Original title stays, changed title is gone
    expect(screen.getByText(taskTitle)).toBeInTheDocument();
    expect(screen.queryByText('Something else entirely')).not.toBeInTheDocument();

    // Assignee and date inputs are disabled again and reverted
    expect(assigneeSelect).toBeDisabled();
    expect((assigneeSelect as HTMLSelectElement).value).toBe(originalAssignee);
    expect(dateBtn).toBeDisabled();
  });
});
