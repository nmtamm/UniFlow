import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KANBAN_STATUSES } from '@/utils/task';
import { renderBoard } from './boardTestUtils';

/** Columns and swimlane groups share role="region", so only the suffix tells them apart. */
const columns = () => screen.findAllByRole('region', { name: / column$/ });
/** The way back out; it exists only while one column is open. */
const wayOut = () => screen.queryAllByRole('button', { name: 'Show all columns' });

const chooseStatus = async (label: string) => {
  await userEvent.click(screen.getByLabelText('Filter by status'));
  await userEvent.click(await screen.findByRole('option', { name: label }));
};

afterEach(() => vi.restoreAllMocks());

it.each(['Purpose', 'Sprint'])('shows a decorative mascot in every empty %s column', async (group) => {
  renderBoard();
  await columns();
  await userEvent.click(screen.getByRole('button', { name: group }));

  const emptyStates = await screen.findAllByText('No tasks');
  for (const state of emptyStates) {
    const mascot = within(state).getByAltText('');
    expect(mascot).toBeVisible();
    expect(mascot).toHaveAttribute('draggable', 'false');
  }
});

describe('Opening one status on its own', () => {
  it('drops the other columns and gives the board to the chosen one', async () => {
    renderBoard();
    expect(await columns()).toHaveLength(KANBAN_STATUSES.length);

    await chooseStatus('On Going');

    const open = await columns();
    expect(open).toHaveLength(1);
    expect(open[0]).toHaveAccessibleName('On Going column');
    expect(within(open[0]).getByText('Connect APIs')).toBeVisible();
    expect(wayOut()).toHaveLength(1);
  });

  it('turns dragging off while one column is open, and back on when they return', async () => {
    renderBoard();
    expect(await screen.findAllByTitle('Drag to move card')).not.toHaveLength(0);

    await chooseStatus('To Do');
    // The only legal drop target is a column that is no longer mounted, so the handles go.
    expect(screen.queryAllByTitle('Drag to move card')).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Show all columns' }));
    expect(await columns()).toHaveLength(KANBAN_STATUSES.length);
    expect(wayOut()).toHaveLength(0);
    expect(screen.getAllByTitle('Drag to move card').length).toBeGreaterThan(0);
  });

  it('keeps the chosen column when it has nothing in it', async () => {
    renderBoard();
    await chooseStatus('Done');
    await userEvent.click(screen.getByLabelText('Filter by sprint'));
    await userEvent.click(await screen.findByRole('option', { name: 'Unsprinted' }));

    const open = await columns();
    expect(open).toHaveLength(1);
    expect(open[0]).toHaveAccessibleName('Done column');
    expect(within(open[0]).getByText('No tasks')).toBeVisible();
  });

  it('opens one column inside every group, with a single way back out', async () => {
    renderBoard();
    await chooseStatus('To Do');
    await userEvent.click(screen.getByRole('button', { name: 'Purpose' }));

    // Task 2 carries a purpose and task 7 does not, so To do spans two groups.
    const grouped = await columns();
    expect(grouped).toHaveLength(2);
    for (const column of grouped) expect(column).toHaveAccessibleName('To Do column');
    expect(wayOut()).toHaveLength(1);
  });
});
