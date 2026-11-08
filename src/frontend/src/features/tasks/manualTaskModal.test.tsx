import { act, cleanup, screen, within } from '@testing-library/react';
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
    expect(screen.getByLabelText(/Relevant resources and documents/i)).toBeInTheDocument();

    // Attach a resource link
    const resourceInput = screen.getByPlaceholderText(/Paste URL/i);
    await userEvent.type(resourceInput, 'https://figma.com/file/uniflow-board-prototype');
    const addLinkBtn = screen.getByRole('button', { name: /Add Link/i });
    await userEvent.click(addLinkBtn);
    expect(screen.getByText('https://figma.com/file/uniflow-board-prototype')).toBeInTheDocument();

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
    expect(await screen.findByText('Deploy automated CI/CD benchmark runner')).toBeInTheDocument();
    expect(
      screen.getByTitle('Resource: https://figma.com/file/uniflow-board-prototype'),
    ).toBeInTheDocument();
  });

  it('hides Project Deliverable from a member who is not a manager of the project', async () => {
    renderApp('/tasks', 'member');

    const openBtn = await screen.findByRole('button', { name: /New personal task/i });
    await userEvent.click(openBtn);

    // Modal opens straight on Personal Task Creation (UC 2.8) with no Project Deliverable choice
    expect(
      await screen.findByRole('heading', { name: /Create personal tracking task \(Member\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Personal Checklist', { selector: '.tag' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Project Deliverable/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Restricted')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Task Title/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Relevant resources and documents/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add task to board/i })).not.toBeDisabled();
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

    expect(screen.getByText('https://github.com/hcmus/uniflow/pull/99')).toBeInTheDocument();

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
    expect(screen.queryByText('https://github.com/hcmus/uniflow/pull/99')).not.toBeInTheDocument();

    // Submit with empty title & description to verify fallback defaults
    const submitBtn = screen.getByRole('button', { name: /Create & Assign Task/i });
    await userEvent.click(submitBtn);

    expect(await screen.findByText(/Verify Discord rate-limit retry logic/)).toBeInTheDocument();
  });

  it('hides Project Deliverable when switching to a project where the user is only a member', async () => {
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

    // Tam is NOT manager in AI_Research_Lab: Project Deliverable disappears and the form
    // switches to a personal task
    expect(
      within(dialog).queryByRole('button', { name: /Project Deliverable/i }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Restricted')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Add task to board/i })).not.toBeDisabled();
    expect(within(dialog).getByLabelText(/Task Title/i)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Relevant resources and documents/i)).toBeInTheDocument();

    // Switching back to CS300_Project brings the Project Deliverable choice back
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/Target Project/i),
      'CS300_Project',
    );
    expect(
      within(dialog).getByRole('button', { name: /Project Deliverable/i }),
    ).toBeInTheDocument();
  });

  it('allows authoring a personal task with attached resources and renders them on personal task cards', async () => {
    renderApp('/tasks', 'member');

    const openBtn = await screen.findByRole('button', { name: /New personal task/i });
    await userEvent.click(openBtn);

    // Modal opens on Personal Task Creation (UC 2.8)
    expect(
      await screen.findByRole('heading', { name: /Create personal tracking task \(Member\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Personal Checklist', { selector: '.tag' })).toBeInTheDocument();

    // Verify presence of "Relevant resources and documents" section
    expect(screen.getByLabelText(/Relevant resources and documents/i)).toBeInTheDocument();

    // Attach a resource link
    const resourceInput = screen.getByPlaceholderText(/Paste URL/i);
    await userEvent.type(resourceInput, 'https://notion.so/my-personal-study-notes');
    const addLinkBtn = screen.getByRole('button', { name: /Add Link/i });
    await userEvent.click(addLinkBtn);
    expect(screen.getByText('https://notion.so/my-personal-study-notes')).toBeInTheDocument();
    expect(screen.getByText('1 attached')).toBeInTheDocument();

    // Attach a second resource link via Enter key (including custom URI scheme)
    await userEvent.type(resourceInput, 'obsidian://open?vault=study{enter}');
    expect(screen.getByText('obsidian://open?vault=study')).toBeInTheDocument();
    expect(screen.getByText('2 attached')).toBeInTheDocument();

    // Verify duplicate resource warning in personal mode
    await userEvent.type(resourceInput, 'https://notion.so/my-personal-study-notes');
    await userEvent.click(addLinkBtn);
    expect(screen.getByText('This resource link is already attached.')).toBeInTheDocument();

    // Remove the second resource
    const removeSecondBtn = screen.getByRole('button', {
      name: /Remove resource obsidian:\/\/open\?vault=study/i,
    });
    await userEvent.click(removeSecondBtn);
    expect(screen.queryByText('obsidian://open?vault=study')).not.toBeInTheDocument();
    expect(screen.getByText('1 attached')).toBeInTheDocument();

    // Fill in personal task title
    const titleInput = screen.getByLabelText(/Task Title/i);
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Review lab 5 benchmark requirements');

    // Submit personal task
    const submitBtn = screen.getByRole('button', { name: /Add task to board/i });
    await userEvent.click(submitBtn);

    // Verify toast confirmation for personal task
    expect(
      await screen.findByText(
        /Created personal task "Review lab 5 benchmark requirements" \(excluded from official project metrics\)\./i,
      ),
    ).toBeInTheDocument();

    // Verify personal task card is rendered on the board with the attached resource link
    expect(await screen.findByText('Review lab 5 benchmark requirements')).toBeInTheDocument();
    expect(
      screen.getByTitle('Resource: https://notion.so/my-personal-study-notes'),
    ).toBeInTheDocument();

    // Verify clicking the personal task card opens TaskDetailModal showing the attached link
    await userEvent.click(screen.getByText('Review lab 5 benchmark requirements'));
    const detailDialog = await screen.findByRole('dialog');
    expect(within(detailDialog).getByText('Personal task')).toBeInTheDocument();
    expect(
      within(detailDialog).getByRole('link', {
        name: 'https://notion.so/my-personal-study-notes',
      }),
    ).toBeInTheDocument();
  });

  it('allows a manager to switch to Personal Task mode, attach resources, and persist them', async () => {
    renderApp('/tasks', 'manager');

    const openBtn = await screen.findByRole('button', { name: /New project task/i });
    await userEvent.click(openBtn);

    // Switch to Personal Task mode
    const personalModeBtn = await screen.findByRole('button', { name: /Personal Task/i });
    await userEvent.click(personalModeBtn);

    expect(
      await screen.findByRole('heading', { name: /Personal Task Creation/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Personal Checklist', { selector: '.tag' })).toBeInTheDocument();

    // Verify "Relevant resources and documents" is present
    expect(screen.getByLabelText(/Relevant resources and documents/i)).toBeInTheDocument();

    // Attach resource
    const resourceInput = screen.getByPlaceholderText(/Paste URL/i);
    await userEvent.type(resourceInput, 'https://github.com/hcmus/personal-eval');
    const addLinkBtn = screen.getByRole('button', { name: /Add Link/i });
    await userEvent.click(addLinkBtn);
    expect(screen.getByText('https://github.com/hcmus/personal-eval')).toBeInTheDocument();

    // Fill title
    const titleInput = screen.getByLabelText(/Task Title/i);
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Manager personal draft notes');

    // Submit
    const submitBtn = screen.getByRole('button', { name: /Add task to board/i });
    await userEvent.click(submitBtn);

    // Verify toast and board rendering
    expect(
      await screen.findByText(
        /Created personal task "Manager personal draft notes" \(excluded from official project metrics\)\./i,
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Manager personal draft notes')).toBeInTheDocument();
    expect(
      screen.getByTitle('Resource: https://github.com/hcmus/personal-eval'),
    ).toBeInTheDocument();
  });

  it('creates task as Pending on board when assigned to employee, navigates from notifications to board popup for acceptance, and moves to To do', async () => {
    // 1. Manager signs in and assigns a task to Tuan Anh (u_anh)
    renderApp('/tasks', 'manager');

    const openBtn = await screen.findByRole('button', { name: /New project task/i });
    await userEvent.click(openBtn);

    const titleInput = screen.getByLabelText(/Task Title/i);
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Implement OAuth2 refresh token rotation');

    // Select Tuan Anh as Assignee
    const assigneeSelect = screen.getByLabelText(/^Assignee/i);
    await userEvent.selectOptions(assigneeSelect, 'u_anh');

    // Submit task
    const submitBtn = screen.getByRole('button', { name: /Create & Assign Task/i });
    await userEvent.click(submitBtn);

    // Verify info toast indicating confirmation is required
    expect(
      await screen.findByText(
        /Sent to their Notifications for confirmation before appearing on board/i,
      ),
    ).toBeInTheDocument();

    // Verify the task is in the Pending column, NOT in To do column yet
    const pendingCol = screen.getByRole('region', { name: 'Pending column' });
    expect(
      within(pendingCol).getByText('Implement OAuth2 refresh token rotation'),
    ).toBeInTheDocument();
    const todoCol = screen.getByRole('region', { name: 'To do column' });
    expect(
      within(todoCol).queryByText('Implement OAuth2 refresh token rotation'),
    ).not.toBeInTheDocument();

    // 2. Member (Tuan Anh) views notifications and clicks the task notification
    cleanup();
    renderApp('/notifications', 'member');

    const notifItem = await screen.findByRole('button', {
      name: /Implement OAuth2 refresh token rotation/i,
    });
    expect(notifItem).toBeInTheDocument();
    await userEvent.click(notifItem);

    // Clicking navigates to Task Board and pops up task information modal
    const acceptBtn = await screen.findByRole('button', { name: /Accept task/i });
    expect(acceptBtn).toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { name: 'Implement OAuth2 refresh token rotation' }).length,
    ).toBeGreaterThanOrEqual(1);

    // Member accepts the task
    await userEvent.click(acceptBtn);
    expect(await screen.findByText('Task accepted.')).toBeInTheDocument();

    // 3. Now the task is in the To do column on the Task Board
    const memberTodoCol = await screen.findByRole('region', { name: 'To do column' });
    expect(
      within(memberTodoCol).getByText('Implement OAuth2 refresh token rotation'),
    ).toBeInTheDocument();
  });
});
