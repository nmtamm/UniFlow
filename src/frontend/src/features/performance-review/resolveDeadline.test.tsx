import { pickDateTime } from './pickerTestUtils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { PerformanceReviewPage } from '@/pages/PerformanceReview/PerformanceReviewPage';
import { api, queryKeys } from '@/services/api';
import type { CycleTrackingSnapshot, ReviewCycle } from '@/types';

vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isManager: true, member: { id: 7 } }) }));
vi.mock('@/hooks/useProjectScope', () => ({
  useProjectScope: () => ({ scope: '1', isAll: false }),
}));
vi.mock('@/components/layout', () => ({ Topbar: () => null }));

afterEach(() => vi.restoreAllMocks());

const cycle: ReviewCycle = {
  id: 'cycle-selected',
  projectId: 1,
  name: 'Quarterly review',
  timeSpan: 'January – March',
  startDate: '2027-01-01',
  endDate: '2027-03-31',
  deadline: new Date(2027, 3, 19, 16, 10).toISOString(),
  status: 'manager_reviewing',
  targetCount: 2,
  memberSubmitted: false,
  hasPending: true,
};

const snapshot: CycleTrackingSnapshot = {
  cycle,
  reviewees: [],
  memberAssignments: [],
  pendingReviewers: [
    {
      id: 'self-2',
      revieweeId: '2',
      revieweeName: 'Alex',
      reviewerId: '2',
      reviewerName: 'Alex',
      type: 'Self-Review',
      skipped: false,
    },
    {
      id: 'peer-2-3',
      revieweeId: '2',
      revieweeName: 'Alex',
      reviewerId: '3',
      reviewerName: 'Sam',
      type: 'Peer Review',
      skipped: true,
    },
  ],
};

async function openResolveDeadline(cachedSnapshot?: CycleTrackingSnapshot) {
  vi.spyOn(api.performanceReview, 'listPerformanceCycles').mockResolvedValue([cycle]);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  if (cachedSnapshot) {
    queryClient.setQueryData(queryKeys.performanceTracking(1, cycle.id), cachedSnapshot);
  }
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={queryClient}>
      <PerformanceReviewPage />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Resolve deadline' }));
  return { user, dialog: within(screen.getByRole('dialog')) };
}

it('refreshes cached data, groups pending reviewers by reviewee, and omits Skip all & Proceed', async () => {
  let finishLoading!: (data: CycleTrackingSnapshot) => void;
  const tracking = vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockReturnValue(
    new Promise((resolve) => {
      finishLoading = resolve;
    }),
  );
  const { dialog } = await openResolveDeadline({ ...snapshot, pendingReviewers: [] });

  expect(tracking).toHaveBeenCalledWith(1, cycle.id);
  expect(dialog.getByRole('status')).toHaveTextContent('Loading cycle deadline');
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeDisabled();
  expect(dialog.queryByRole('button', { name: 'Skip all & Proceed' })).not.toBeInTheDocument();

  finishLoading(snapshot);
  expect(await dialog.findAllByText('Alex', { exact: true })).toHaveLength(2);
  expect(dialog.queryByText('Sam')).not.toBeInTheDocument();
  expect(dialog.getByText('1 overdue')).toBeInTheDocument();
});

it('keeps writes disabled on load errors and re-enables Save Extension after retry', async () => {
  vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking')
    .mockRejectedValueOnce(new Error('Tracking unavailable'))
    .mockResolvedValue({ ...snapshot, pendingReviewers: [] });
  const { user, dialog } = await openResolveDeadline();

  expect(await dialog.findByRole('alert')).toHaveTextContent('Tracking unavailable');
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeDisabled();
  await user.click(dialog.getByRole('button', { name: 'Retry' }));

  expect(await dialog.findByText('No pending reviewers remaining.')).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeEnabled();
});

it('shakes, clears to placeholder, and alerts when the extended deadline is <= current time', async () => {
  vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockResolvedValue(snapshot);
  const { user, dialog } = await openResolveDeadline();

  const deadline = await dialog.findByLabelText('Extended Deadline');
  await pickDateTime(user, deadline, '2026-12-01T10:00');

  expect(deadline).toHaveTextContent('-- --, ----, --:--');
  expect(deadline.closest('.dtp')).toHaveClass('dtp-shaking');
  expect(dialog.getByRole('alert')).toHaveTextContent('Extended deadline must be later than current time');
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeDisabled();
});

it('initializes the form from the tracking deadline and reopens all reviewers on save', async () => {
  vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockResolvedValue(snapshot);
  const save = vi
    .spyOn(api.performanceReview, 'resolvePerformanceCycleDeadline')
    .mockResolvedValue(cycle);
  const { user, dialog } = await openResolveDeadline();

  const deadline = await dialog.findByLabelText('Extended Deadline');
  expect(deadline).toHaveTextContent('Apr 19, 2027, 16:10');
  expect(dialog.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
  await pickDateTime(user, deadline, '2027-04-20T00:15');
  await user.click(dialog.getByRole('button', { name: 'Save Extension' }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText('Confirm Deadline Extension?')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(save).toHaveBeenCalledExactlyOnceWith(1, cycle.id, {
    extendedDeadline: new Date(2027, 3, 20, 0, 15).toISOString(),
    skippedReviewerIds: [],
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});


