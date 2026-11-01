import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';
import { useProjectScopeStore } from '@/stores/projectScopeStore';

describe('Redesigned Manual Task Creation & Assignment UI (UC 2.7 & 2.8)', () => {
  it('allows a manager to open Manual Task Assignment modal with UC 2.7 fields and resources', async () => {
    renderApp('/tasks', 'manager');

    // Click "New project task" button
    const openBtn = await screen.findByRole('button', { name: /New project task/i });
    await userEvent.click(openBtn);

    // Verify modal headers and badge
    expect(
      await screen.findByRole('heading', { name: /Manual Task Assignment/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Project Deliverable', { selector: '.tag' })).toBeInTheDocument();

    // Verify presence of all simplified attributes
    expect(screen.getByLabelText(/Task Title/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Description/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Target Project/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Assignee/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Purpose/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Deadline/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Sprint/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Parent Task \(if any\)/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/Relevant resources and documents/i),
    ).toBeInTheDocument();

    // Attach a resource link
    const resourceInput = screen.getByPlaceholderText(/Paste URL/i);
    await userEvent.type(resourceInput, 'https://figma.com/file/uniflow-board-prototype');
    const addLinkBtn = screen.getByRole('button', { name: /Add Link/i });
    await userEvent.click(addLinkBtn);
    expect(
      screen.getByText('https://figma.com/file/uniflow-board-prototype'),
    ).toBeInTheDocument();

    // Fill in a custom deliverable
    const titleInput = screen.getByLabelText(/Task Title/i);
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Deploy automated CI/CD benchmark runner');

    // Submit task
    const submitBtn = screen.getByRole('button', { name: /Create & Assign Task/i });
    await userEvent.click(submitBtn);

    // Verify toast confirmation mentioning DB trigger dispatch
    expect(
      await screen.findByText(/Database triggers dispatched assignment notification/i),
    ).toBeInTheDocument();

    // Verify the new card is rendered on the Kanban board with the attached resource link
    expect(
      await screen.findByText('Deploy automated CI/CD benchmark runner'),
    ).toBeInTheDocument();
    expect(
      screen.getByTitle('Resource: https://figma.com/file/uniflow-board-prototype'),
    ).toBeInTheDocument();
  });

  it('enforces Alternative 2 when a non-manager member attempts project task creation', async () => {
    renderApp('/tasks', 'member');

    // Member button says "New personal task"
    const openBtn = await screen.findByRole('button', { name: /New personal task/i });
    await userEvent.click(openBtn);

    // Modal defaults to Personal Task Creation (UC 2.8)
    expect(
      await screen.findByRole('heading', { name: /Create personal tracking task \(Member\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Personal Checklist', { selector: '.tag' })).toBeInTheDocument();

    // Non-manager clicks "Project Deliverable"
    const projectTab = screen.getByRole('button', {
      name: /Project Deliverable/i,
    });
    await userEvent.click(projectTab);

    // Verify Alternative 2 simplified announcement is displayed
    expect(
      await screen.findByText(/This feature is only available to manager members/i),
    ).toBeInTheDocument();

    // Verify all other elements of Project Deliverable mode are deleted/hidden
    expect(screen.queryByLabelText(/Task Title/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Description/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Target Project/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Assignee/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Purpose/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Deadline/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Forbidden/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create & Assign Task/i })).not.toBeInTheDocument();

    // Click "Switch to Personal Task"
    const switchBackBtn = screen.getByRole('button', {
      name: /Switch to Personal Task/i,
    });
    await userEvent.click(switchBackBtn);

    // Personal mode restored
    expect(screen.getByRole('button', { name: /Add task to board/i })).not.toBeDisabled();
    expect(screen.getByLabelText(/Task Title/i)).toBeInTheDocument();
  });

  it('handles duplicate resource warning, resource removal, and subtask parent link', async () => {
    renderApp('/tasks', 'manager');

    const openBtn = await screen.findByRole('button', { name: /New project task/i });
    await userEvent.click(openBtn);

    // Add custom resource link
    const resourceInput = screen.getByPlaceholderText(/Paste URL/i);
    await userEvent.type(resourceInput, 'https://github.com/hcmus/uniflow/pull/99');
    const addLinkBtn = screen.getByRole('button', { name: /Add Link/i });
    await userEvent.click(addLinkBtn);

    expect(
      screen.getByText('https://github.com/hcmus/uniflow/pull/99'),
    ).toBeInTheDocument();

    // Try adding duplicate
    await userEvent.type(resourceInput, 'https://github.com/hcmus/uniflow/pull/99');
    await userEvent.click(addLinkBtn);
    expect(screen.getByText('This resource link is already attached.')).toBeInTheDocument();

    // Select Parent task link (subtask hierarchy)
    const parentSelect = screen.getByLabelText(/Parent Task \(if any\)/i);
    await userEvent.selectOptions(parentSelect, 'TASK-101');
    expect(screen.getByText('Subtask Linked')).toBeInTheDocument();

    // Select Sprint allocation
    const sprintSelect = screen.getByLabelText(/^Sprint/i);
    await userEvent.selectOptions(sprintSelect, 'Sprint 2');

    // Remove the resource link
    const removeBtn = screen.getByRole('button', {
      name: /Remove resource https:\/\/github.com\/hcmus\/uniflow\/pull\/99/i,
    });
    await userEvent.click(removeBtn);
    expect(
      screen.queryByText('https://github.com/hcmus/uniflow/pull/99'),
    ).not.toBeInTheDocument();

    // Submit with empty title & description to verify fallback defaults
    const submitBtn = screen.getByRole('button', { name: /Create & Assign Task/i });
    await userEvent.click(submitBtn);

    expect(
      await screen.findByText(/Verify Discord rate-limit retry logic/),
    ).toBeInTheDocument();
  });

  it('enforces Alternative 2 dynamically when switching to a project where the user is only a member', async () => {
    // Tam is manager in CS300_Project and member in AI_Research_Lab
    renderApp('/tasks', 'manager');
    act(() => {
      useProjectScopeStore.getState().setScope('ALL');
    });

    const openBtn = await screen.findByRole('button', { name: /New project task/i });
    await userEvent.click(openBtn);

    const dialog = screen.getByRole('dialog');

    // Initial state: CS300_Project (Manager authorized)
    expect(within(dialog).getByText('Manager')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Task Title/i)).toBeInTheDocument();

    // Switch target project to AI_Research_Lab
    const projectSelect = within(dialog).getByLabelText(/Target Project/i);
    await userEvent.selectOptions(projectSelect, 'AI_Research_Lab');

    // Alternative 2 should activate because Tam is NOT manager in AI_Research_Lab
    expect(
      await within(dialog).findByText(
        /This feature is only available to manager members/i,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Restricted')).toBeInTheDocument();

    // Form fields are removed/hidden upon blocking
    expect(within(dialog).queryByLabelText(/Task Title/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Create & Assign Task/i })).not.toBeInTheDocument();

    // User switches to Personal Task mode
    const switchBtn = within(dialog).getByRole('button', { name: /Switch to Personal Task/i });
    await userEvent.click(switchBtn);

    // Personal Task mode restored
    expect(within(dialog).getByRole('button', { name: /Add task to board/i })).not.toBeDisabled();
    expect(within(dialog).getByLabelText(/Task Title/i)).toBeInTheDocument();
  });
});

