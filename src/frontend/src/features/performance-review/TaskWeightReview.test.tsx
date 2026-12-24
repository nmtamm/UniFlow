import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { ReviewEvidenceTask } from '@/types';
import { TaskWeightReview } from './TaskWeightReview';

const task: ReviewEvidenceTask = {
  id: 1,
  title: 'Plan',
  status: 'On-Time',
  deadline: '2026-10-01',
  completionTime: '2026-09-30',
  managerReview: 'Scope approved',
  selfWeight: 'normal',
  managerWeight: 'normal',
};
const tasks: ReviewEvidenceTask[] = [
  task,
  { ...task, id: 2, title: 'Test', selfWeightReviewed: true, managerReview: 'Passed' },
  { ...task, id: 3, title: 'Ship', status: 'Pending' },
];

it('keeps position separate from progress, skips pending and wraps to the first missing choice', async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue(undefined);
  render(<TaskWeightReview tasks={tasks} role="self" onChange={save} />);
  expect(screen.getByText('1/2 reviewed')).toBeVisible();
  expect(screen.getByText('Scope approved')).toBeVisible();
  const btn = (name: RegExp) => screen.getByRole('button', { name });
  expect(btn(/Normal/)).toHaveAttribute('aria-pressed', 'false');
  await user.click(btn(/Next/));
  expect(btn(/Normal/)).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Passed')).toBeVisible();
  await user.click(btn(/Next/));
  expect(screen.getByText('3 / 3')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Normal/ })).toBeNull();
  await user.click(btn(/Next unchecked/));
  expect(screen.getByText('1 / 3')).toBeVisible();
  await user.click(btn(/Normal/));
  expect(save).toHaveBeenCalledWith(1, 'normal');
  expect(screen.getByText('1 / 3')).toBeVisible();
});

it('supports keyboard navigation and independent manager calibration', async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue(undefined);
  render(<TaskWeightReview tasks={tasks} role="manager" compareSelf onChange={save} />);
  expect(screen.getByText('0/2 reviewed')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Plan/ }));
  await user.keyboard('{ArrowDown}3');
  expect(screen.getByText('Self: normal')).toBeVisible();
  expect(save).toHaveBeenCalledWith(2, 'heavy');
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  expect(screen.getByText('1 / 3')).toBeVisible();
});

it('never writes peer weights even with a supplied callback and keyboard shortcuts', async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  render(<TaskWeightReview tasks={tasks} role="peer" onChange={save} />);
  const panel = within(screen.getByRole('region', { name: 'Assigned tasks' }));
  await user.click(panel.getByRole('button', { name: /Plan/ }));
  await user.keyboard('1{ArrowDown}2');
  expect(save).not.toHaveBeenCalled();
  expect(panel.getByText('Passed')).toBeVisible();
  expect(panel.queryByText(/reviewed/)).toBeNull();
  expect(panel.queryByRole('group', { name: /weight/i })).toBeNull();
  expect(panel.getByText('Self weight')).toBeVisible();
});

it('keeps failed saves unchecked and lets the reviewer retry', async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  render(<TaskWeightReview tasks={[task]} role="self" onChange={save} />);
  await user.click(screen.getByRole('button', { name: /Normal/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('not saved');
  expect(screen.getByText('0/1 reviewed')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Normal/ }));
  expect(save).toHaveBeenCalledTimes(2);
});

it('tracks saving and error state independently per task when switching rapidly', async () => {
  const user = userEvent.setup();
  let rejectFirst!: (err: Error) => void;
  const firstCall = new Promise<void>((_, reject) => {
    rejectFirst = reject;
  });
  const save = vi.fn().mockReturnValueOnce(firstCall).mockResolvedValueOnce(undefined);

  render(<TaskWeightReview tasks={tasks} role="self" onChange={save} />);

  // Click weight on Task 1 (in flight), immediately move to Task 2 and click weight
  await user.click(screen.getByRole('button', { name: /Heavy/ }));
  await user.click(screen.getByRole('button', { name: /Next/ }));
  await user.click(screen.getByRole('button', { name: /Light/ }));

  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenNthCalledWith(1, 1, 'heavy');
  expect(save).toHaveBeenNthCalledWith(2, 2, 'light');

  // Reject Task 1 while viewing Task 2: Task 2 should NOT display Task 1's error
  rejectFirst(new Error('network'));
  await Promise.resolve();
  expect(screen.queryByRole('alert')).toBeNull();

  // Navigate back to Task 1: Task 1 displays its own error
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('not saved');
});

it('renders read-only calibrated weight summary for final reports', () => {
  const finalTask: ReviewEvidenceTask = {
    ...task,
    selfWeight: 'light',
    managerWeight: 'heavy',
  };
  render(<TaskWeightReview tasks={[finalTask]} role="final" historical compareSelf />);
  const panel = within(screen.getByRole('region', { name: 'Assigned tasks' }));
  expect(panel.queryByRole('group', { name: /weight/i })).toBeNull();
  expect(panel.getByText('Calibrated weight')).toBeVisible();
  expect(panel.getByText('Heavy (3 pts) · Self: 1 pt')).toBeVisible();
  expect(panel.getByText('Read only')).toBeVisible();
});
