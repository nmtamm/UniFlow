import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { monthName, today } from '@/utils/date';
import { renderCalendar, row } from './calendarTestUtils';

/** Day `day` of the month the calendar opens on, as the API would serve it. */
const thisMonth = (day: number, time = 'T17:00:00+07:00') =>
  `${today().slice(0, 8)}${String(day).padStart(2, '0')}${time}`;

/** The cell button for one day, awaited by the exact label the calendar gives it. */
const cell = (day: number, count: string) =>
  screen.findByRole('button', { name: `${thisMonth(day, '').slice(0, 10)}: ${count}` });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Dashboard calendar', () => {
  it('puts a task with a timestamped due date on its own day', async () => {
    renderCalendar({ rows: [row(1, 'Connect APIs', thisMonth(21))] });

    const day21 = await cell(21, '1 task');
    expect(within(day21).getByText('Connect APIs')).toBeVisible();
    // The time in the due date must not leak into a neighbouring cell.
    expect(within(await cell(22, '0 tasks')).queryByText('Connect APIs')).not.toBeInTheDocument();
  });

  it('tints each day by its dominant status and shows exact status inside the day modal', async () => {
    renderCalendar({
      rows: [
        row(1, 'Connect APIs', thisMonth(21), { status: 'on-going' }),
        row(2, 'Review prototype', thisMonth(22), { status: 'in-review' }),
        row(3, 'Set up repository', thisMonth(23), { status: 'done' }),
        row(4, 'Revise prototype', thisMonth(21), { status: 'rework-requested' }),
      ],
    });

    const day21 = await cell(21, '2 tasks');
    expect(day21).toHaveAttribute('data-status', 'on-going');
    expect(await cell(22, '1 task')).toHaveAttribute('data-status', 'in-review');
    expect(await cell(23, '1 task')).toHaveAttribute('data-status', 'done');

    await userEvent.click(day21);
    expect(within(await screen.findByRole('dialog')).getByText('Rework requested')).toBeVisible();
  });

  it('gathers both projects in the All Projects scope', async () => {
    renderCalendar({
      scope: 'ALL',
      rows: [
        row(1, 'Connect APIs', thisMonth(21)),
        row(2, 'Map the onboarding flow', thisMonth(21), { projectId: 2 }),
      ],
    });

    const day21 = await cell(21, '2 tasks');
    expect(within(day21).getByText(/Connect APIs/)).toBeVisible();
    expect(within(day21).getByText(/Map the onboarding flow/)).toBeVisible();
  });

  it('opens the day with every task due on it', async () => {
    renderCalendar({
      rows: [
        row(1, 'Connect APIs', thisMonth(21)),
        row(2, 'Write the release notes', thisMonth(21), { status: 'on-going' }),
        row(3, 'Set up repository', thisMonth(22)),
      ],
    });

    await userEvent.click(await cell(21, '2 tasks'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('2 tasks due — 2 still open')).toBeVisible();
    expect(within(dialog).getByText('Connect APIs')).toBeVisible();
    expect(within(dialog).queryByText('Set up repository')).not.toBeInTheDocument();
  });

  it('says a month is empty and points at the month that is not', async () => {
    renderCalendar({ rows: [row(1, 'Connect APIs', thisMonth(21))] });
    await cell(21, '1 task');

    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByText(/Nothing due in/)).toBeVisible();
    const back = screen.getByRole('button', {
      name: new RegExp(`Go to ${monthName(Number(today().slice(5, 7)) - 1)}`),
    });
    await userEvent.click(back);
    expect(within(await cell(21, '1 task')).getByText('Connect APIs')).toBeVisible();
  });

  it('leaves a task with no due date off the grid', async () => {
    renderCalendar({
      rows: [row(1, 'Connect APIs', thisMonth(21)), row(2, 'Someday idea', null)],
    });

    await cell(21, '1 task');
    expect(screen.queryByText('Someday idea')).not.toBeInTheDocument();
  });

  it('shows Tori mascot and empty state when clicking a day with no tasks', async () => {
    renderCalendar({ rows: [row(1, 'Connect APIs', thisMonth(21))] });

    await userEvent.click(await cell(22, '0 tasks'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Nothing scheduled')).toBeVisible();
    expect(within(dialog).getByText('You have no tasks due on this day.')).toBeVisible();
    expect(dialog.querySelector('img[data-mascot="tori"]')).not.toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Open task board' })).toBeVisible();
  });
});
