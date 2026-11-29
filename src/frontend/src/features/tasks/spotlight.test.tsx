import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTaskBoardStore } from '@/stores/taskBoardStore';
import { renderBoard } from './boardTestUtils';
import { TASK_SPOTLIGHT_MS } from './useTaskSpotlight';

const card = (title: string) => screen.getByLabelText(`${title}. Open details`);

afterEach(() => {
  // The store outlives the render, so reset it the way the app would: inside React's batch.
  act(() => useTaskBoardStore.getState().resetTaskBoard());
  vi.useRealTimers();
});

describe('task board spotlight', () => {
  it('marks only the tasks the person arrived to see, and says where they came from', async () => {
    renderBoard({ path: '/tasks?spotlight=2,3&spotlightFrom=calendar' });

    expect(
      await screen.findByText('Marked the 2 tasks you opened from the calendar.'),
    ).toBeVisible();
    expect(card('Build project board')).toHaveClass('task-spotlight');
    expect(card('Connect APIs')).toHaveClass('task-spotlight');
    expect(card('Set up repository')).not.toHaveClass('task-spotlight');
  });

  it('names the reminders as the source and counts a single task', async () => {
    renderBoard({ path: '/tasks?spotlight=3&spotlightFrom=reminders' });

    expect(await screen.findByText('Marked the task from your reminders.')).toBeVisible();
  });

  it('says so when the marked tasks are outside this project view', async () => {
    renderBoard({ path: '/tasks?spotlight=4321&spotlightFrom=reminders' });

    expect(await screen.findByText('Those tasks are not in this project view.')).toBeVisible();
  });

  it('lets the board go back to normal after the window', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderBoard({ path: '/tasks?spotlight=3&spotlightFrom=reminders' });

    await waitFor(() => expect(card('Connect APIs')).toHaveClass('task-spotlight'));

    await act(async () => {
      vi.advanceTimersByTime(TASK_SPOTLIGHT_MS + 50);
    });

    expect(card('Connect APIs')).not.toHaveClass('task-spotlight');
    expect(screen.queryByText(/^Marked the/)).toBeNull();
  });

  it('offers to show marked tasks a filter is hiding', async () => {
    useTaskBoardStore.getState().setFilters((filters) => ({ ...filters, status: 'in-review' }));
    renderBoard({ path: '/tasks?spotlight=2,3&spotlightFrom=calendar' });

    expect(await screen.findByText('2 are hidden by your filters.')).toBeVisible();
    expect(screen.queryByLabelText('Build project board. Open details')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Show these tasks' }));

    await waitFor(() => expect(card('Build project board')).toHaveClass('task-spotlight'));
    expect(screen.queryByText('2 are hidden by your filters.')).toBeNull();
  });
});
