import { pickDateTime } from './pickerTestUtils';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { PerformanceReviewPage } from '@/pages/PerformanceReview/PerformanceReviewPage';
import { api } from '@/services/api';
import type { ReviewCycle } from '@/types';

vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isManager: true, member: { id: 7 } }) }));
vi.mock('@/hooks/useProjectScope', () => ({
  useProjectScope: () => ({ scope: '1', isAll: false }),
}));
vi.mock('@/components/layout', () => ({
  Topbar: ({ actions }: { actions?: ReactNode }) => actions ?? null,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('opens a fresh cycle form with local dates and submits the edited deadline independently', async () => {
  vi.stubEnv('VITE_PERFORMANCE_REVIEW', 'true');
  vi.setSystemTime(new Date(2026, 11, 7));
  const deadlineLocal = '2026-12-25T14:35';
  const deadlineUtc = new Date(2026, 11, 25, 14, 35).toISOString();
  const cycle: ReviewCycle = {
    id: 'new-cycle',
    projectId: 1,
    name: 'Performance Review Cycle',
    startDate: '2026-11-06',
    endDate: '2026-12-05',
    deadline: deadlineUtc,
    timeSpan: '06/11/2026 – 05/12/2026',
    status: 'peer_reviewing',
    targetCount: 0,
    memberSubmitted: false,
    hasPending: false,
  };
  vi.spyOn(api.performanceReview, 'listPerformanceCycles')
    .mockResolvedValueOnce([])
    .mockResolvedValue([cycle]);
  vi.spyOn(api.projects, 'listMembers').mockResolvedValue([]);
  const create = vi.spyOn(api.performanceReview, 'createPerformanceCycle').mockResolvedValue(cycle);
  vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockResolvedValue({
    cycle,
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <PerformanceReviewPage />
    </QueryClientProvider>,
  );

  const open = screen.getByRole('button', { name: 'Create Review Cycle' });
  await user.click(open);
  let dialog = within(screen.getByRole('dialog'));
  expect(
    dialog.queryAllByRole('button', { name: /^(Custom Range|Q[1-4]|H[12]|Full Year)$/ }),
  ).toHaveLength(0);
  expect(dialog.getByLabelText('Cycle Name')).toHaveValue('Performance Review Cycle');
  expect(dialog.getByLabelText('Start Date')).toHaveTextContent('Nov 6, 2026');
  expect(dialog.getByLabelText('End Date')).toHaveTextContent('Dec 6, 2026');
  expect(dialog.getByLabelText(/Submission Deadline/)).toHaveTextContent('Dec 20, 2026, 23:59');

  await pickDateTime(user, dialog.getByLabelText('End Date'), '2026-12-03');
  await user.click(dialog.getByRole('button', { name: 'Cancel' }));
  vi.setSystemTime(new Date(2026, 11, 8));
  await user.click(open);
  dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Start Date')).toHaveTextContent('Nov 7, 2026');
  expect(dialog.getByLabelText('End Date')).toHaveTextContent('Dec 7, 2026');
  const deadline = dialog.getByLabelText(/Submission Deadline/);
  expect(deadline).toHaveTextContent('Dec 21, 2026, 23:59');

  await pickDateTime(user, deadline, deadlineLocal);
  await pickDateTime(user, dialog.getByLabelText('Start Date'), '2026-11-06');
  await pickDateTime(user, dialog.getByLabelText('End Date'), '2026-12-05');
  expect(deadline).toHaveTextContent('Dec 25, 2026, 14:35');

  await user.click(dialog.getByRole('button', { name: 'Launch Review Cycle' }));
  await waitFor(() => {
    expect(create).toHaveBeenCalledExactlyOnceWith(1, {
      name: 'Performance Review Cycle',
      startDate: '2026-11-06',
      endDate: '2026-12-05',
      deadline: deadlineUtc,
      metrics: ['completion_rate', 'on_time_rate', 'calibrated_points'],
      assignments: [],
    });
  });
  await user.click(await screen.findByRole('button', { name: 'Return to cycle overview' }));
  expect(await screen.findByText('2026-12-25 · 14:35')).toBeInTheDocument();
});


