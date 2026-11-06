import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

describe('Kanban Drag-and-Drop and Action Interactions', () => {
  it('renders all five droppable columns with drag handles on cards', async () => {
    renderApp('/tasks', 'manager');

    // Verify all five columns are present as accessible droppable regions
    const pendingCol = await screen.findByRole('region', { name: 'Pending column' });
    const todoCol = screen.getByRole('region', { name: 'To do column' });
    const inProgressCol = screen.getByRole('region', { name: 'In progress column' });
    const inReviewCol = screen.getByRole('region', { name: 'In review column' });
    const doneCol = screen.getByRole('region', { name: 'Done column' });

    expect(pendingCol).toBeInTheDocument();
    expect(todoCol).toBeInTheDocument();
    expect(inProgressCol).toBeInTheDocument();
    expect(inReviewCol).toBeInTheDocument();
    expect(doneCol).toBeInTheDocument();

    // Verify task cards have drag handles rendered
    const dragHandles = screen.getAllByTitle('Drag to move card');
    expect(dragHandles.length).toBeGreaterThan(0);
  });

  it('provides both direct action buttons and drag capability on task cards', async () => {
    renderApp('/tasks', 'manager');

    // Verify action buttons exist alongside drag handles
    const todoCol = await screen.findByRole('region', { name: 'To do column' });
    const startButtons = within(todoCol).getAllByRole('button', { name: 'Start task' });
    expect(startButtons.length).toBeGreaterThan(0);

    const inProgressCol = await screen.findByRole('region', { name: 'In progress column' });
    const reviewButtons = within(inProgressCol).getAllByRole('button', { name: 'Send to review' });
    expect(reviewButtons.length).toBeGreaterThan(0);

    const inReviewCol = await screen.findByRole('region', { name: 'In review column' });
    const approveButtons = within(inReviewCol).getAllByRole('button', { name: '✓ Approve' });
    const reworkButtons = within(inReviewCol).getAllByRole('button', { name: 'Request rework' });
    expect(approveButtons.length).toBeGreaterThan(0);
    expect(reworkButtons.length).toBeGreaterThan(0);
  });

  it('allows moving tasks via action buttons while preserving card state', async () => {
    renderApp('/tasks', 'member');

    // Find a task in todo column and click "Start task"
    const todoCol = await screen.findByRole('region', { name: 'To do column' });
    const taskCard = within(todoCol)
      .getByText('Review interactive prototype HTML draft')
      .closest('article')!;
    const startButton = within(taskCard).getByRole('button', { name: 'Start task' });

    await userEvent.click(startButton);

    // Verify toast notification and card move to "In progress"
    expect(
      await screen.findByText('Moved "Review interactive prototype HTML draft" to In progress.'),
    ).toBeInTheDocument();

    const inProgressCol = await screen.findByRole('region', { name: 'In progress column' });
    expect(
      within(inProgressCol).getByText('Review interactive prototype HTML draft'),
    ).toBeInTheDocument();
  });

  it('renders primary CTA for new tasks and minimal check indicator in Done column', async () => {
    renderApp('/tasks', 'manager');

    // Primary CTA is present
    const newBtn = await screen.findByRole('button', { name: /New project task/ });
    expect(newBtn).toBeInTheDocument();

    // Done column cards have minimal check indicator and do not have alarming overdue text
    const doneCol = await screen.findByRole('region', { name: 'Done column' });
    const doneCard = within(doneCol)
      .getByText('Set up GitHub repository structure & branch rules')
      .closest('article')!;
    expect(doneCard).toBeInTheDocument();

    // Completed cards must NOT display red overdue text
    const dateElement = within(doneCard).getByTitle(/Due:/);
    expect(dateElement.className).not.toContain('text-red');
    // Redundant text "✓ Done" is suppressed; minimal check indicator is present
    expect(within(doneCard).queryByText('✓ Done')).not.toBeInTheDocument();
    expect(within(doneCard).getByLabelText('Completed')).toBeInTheDocument();
  });
});
