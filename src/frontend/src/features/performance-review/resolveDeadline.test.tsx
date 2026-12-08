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

it('refreshes cached data before allowing a skip and submits only the pending reviewer IDs', async () => {
  let finishLoading!: (data: CycleTrackingSnapshot) => void;
  const tracking = vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockReturnValue(
    new Promise((resolve) => {
      finishLoading = resolve;
    }),
  );
  const skip = vi
    .spyOn(api.performanceReview, 'skipPendingPerformanceReviewers')
    .mockResolvedValue(cycle);
  const { user, dialog } = await openResolveDeadline({ ...snapshot, pendingReviewers: [] });

  expect(tracking).toHaveBeenCalledWith(1, cycle.id);
  expect(dialog.getByRole('status')).toHaveTextContent('Loading cycle deadline');
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeDisabled();
  expect(dialog.getByRole('button', { name: 'Skip all & Proceed' })).toBeDisabled();

  finishLoading(snapshot);
  expect(await dialog.findByText('Alex', { exact: true })).toBeInTheDocument();
  expect(dialog.queryByText('Sam')).not.toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Skip all & Proceed' }));
  expect(skip).toHaveBeenCalledExactlyOnceWith(1, cycle.id, ['self-2']);
});

it('keeps writes disabled on load errors and prevents a skip when nothing is pending after retry', async () => {
  vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking')
    .mockRejectedValueOnce(new Error('Tracking unavailable'))
    .mockResolvedValue({ ...snapshot, pendingReviewers: [] });
  const { user, dialog } = await openResolveDeadline();

  expect(await dialog.findByRole('alert')).toHaveTextContent('Tracking unavailable');
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeDisabled();
  expect(dialog.getByRole('button', { name: 'Skip all & Proceed' })).toBeDisabled();
  await user.click(dialog.getByRole('button', { name: 'Retry' }));

  expect(await dialog.findByText('No pending reviewers remaining.')).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Skip all & Proceed' })).toBeDisabled();
  expect(dialog.getByRole('button', { name: 'Save Extension' })).toBeEnabled();
});

it('initializes the form from the tracking deadline and submits the selected reviewers', async () => {
  vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockResolvedValue(snapshot);
  const save = vi
    .spyOn(api.performanceReview, 'resolvePerformanceCycleDeadline')
    .mockResolvedValue(cycle);
  const { user, dialog } = await openResolveDeadline();

  const deadline = await dialog.findByLabelText('Extended Deadline');
  expect(deadline).toHaveTextContent('Apr 19, 2027, 16:10');
  await pickDateTime(user, deadline, '2027-04-20T00:15');
  await user.click(dialog.getByRole('button', { name: 'Skip' }));
  await user.click(dialog.getByRole('button', { name: 'Save Extension' }));
  expect(save).toHaveBeenCalledExactlyOnceWith(1, cycle.id, {
    extendedDeadline: new Date(2027, 3, 20, 0, 15).toISOString(),
    skippedReviewerIds: ['self-2'],
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});


