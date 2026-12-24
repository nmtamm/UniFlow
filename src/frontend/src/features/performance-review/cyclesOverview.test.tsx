import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { ReviewCycle } from '@/types';
import { CyclesOverview } from './CyclesOverview';

const SAMPLE_CYCLES: ReviewCycle[] = [
  {
    id: 'c-needs',
    projectId: 1,
    name: 'Nov 2026 Peer Review',
    timeSpan: '2026-11-01 – 2026-11-30',
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    deadline: '2026-12-22T16:59:00.000Z',
    status: 'peer_reviewing',
    targetCount: 3,
    memberSubmitted: false,
    hasPending: true,
  },
  {
    id: 'c-ready',
    projectId: 1,
    name: 'Dec 2026 Sprint 2 Review',
    timeSpan: '2026-11-15 – 2026-12-05',
    startDate: '2026-11-15',
    endDate: '2026-12-05',
    deadline: '2026-12-18T16:59:00.000Z',
    status: 'peer_reviewing',
    targetCount: 2,
    memberSubmitted: true,
    hasPending: false,
  },
  {
    id: 'c-done',
    projectId: 1,
    name: 'Q3 2026 Performance Review',
    timeSpan: '2026-07-01 – 2026-09-30',
    startDate: '2026-07-01',
    endDate: '2026-09-30',
    deadline: '2026-10-14T16:59:00.000Z',
    status: 'completed',
    targetCount: 3,
    memberSubmitted: true,
    hasPending: false,
  },
];

it('filters cycles by stage chip and restores all cycles via All cycles or Show all cycles', async () => {
  const user = userEvent.setup();
  render(
    <CyclesOverview
      isManager={false}
      cycles={SAMPLE_CYCLES}
      isLoading={false}
      errorMessage={null}
      onCreateCycle={vi.fn()}
      onOpenWorkspace={vi.fn()}
      onOpenTracking={vi.fn()}
      onOpenFinalReport={vi.fn()}
      onOpenResolveDeadline={vi.fn()}
    />,
  );

  const filterBar = within(screen.getByRole('group', { name: 'Filter cycles by stage' }));
  const allBtn = filterBar.getByRole('button', { name: /All cycles/ });
  expect(allBtn).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Nov 2026 Peer Review')).toBeInTheDocument();
  expect(screen.getByText('Dec 2026 Sprint 2 Review')).toBeInTheDocument();
  expect(screen.getByText('Q3 2026 Performance Review')).toBeInTheDocument();

  await user.click(filterBar.getByRole('button', { name: /Needs your review/ }));
  expect(screen.getByText('Nov 2026 Peer Review')).toBeInTheDocument();
  expect(screen.queryByText('Dec 2026 Sprint 2 Review')).not.toBeInTheDocument();
  expect(screen.queryByText('Q3 2026 Performance Review')).not.toBeInTheDocument();
  expect(screen.queryByText(/^Showing /)).not.toBeInTheDocument();

  await user.click(allBtn);
  expect(allBtn).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Dec 2026 Sprint 2 Review')).toBeInTheDocument();
  expect(screen.getByText('Q3 2026 Performance Review')).toBeInTheDocument();

  await user.click(filterBar.getByRole('button', { name: /In manager review/ }));
  expect(screen.getByText(/No cycles in “In manager review” right now\./)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Show all cycles' }));
  expect(allBtn).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Nov 2026 Peer Review')).toBeInTheDocument();
});

it('uses consistent action labels for member and manager stages', () => {
  const mixedCycles: ReviewCycle[] = [
    ...SAMPLE_CYCLES,
    {
      id: 'c-mgr',
      projectId: 1,
      name: 'Oct 2026 Overdue Calibration',
      timeSpan: '2026-10-01 – 2026-10-31',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      deadline: '2026-11-15T16:59:00.000Z',
      status: 'manager_reviewing',
      targetCount: 2,
      memberSubmitted: true,
      hasPending: false,
    },
  ];

  const { unmount } = render(
    <CyclesOverview
      isManager={false}
      cycles={mixedCycles}
      isLoading={false}
      errorMessage={null}
      onCreateCycle={vi.fn()}
      onOpenWorkspace={vi.fn()}
      onOpenTracking={vi.fn()}
      onOpenFinalReport={vi.fn()}
      onOpenResolveDeadline={vi.fn()}
    />,
  );
  expect(screen.getAllByRole('button', { name: 'Review' })).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'View my reviews' })).toHaveLength(2);
  unmount();

  render(
    <CyclesOverview
      isManager
      cycles={mixedCycles}
      isLoading={false}
      errorMessage={null}
      onCreateCycle={vi.fn()}
      onOpenWorkspace={vi.fn()}
      onOpenTracking={vi.fn()}
      onOpenFinalReport={vi.fn()}
      onOpenResolveDeadline={vi.fn()}
    />,
  );
  expect(screen.getAllByRole('button', { name: 'Track' })).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Review' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View final report' })).toBeInTheDocument();
});

it('lets managers delete any cycle after confirmation and hides delete for members', async () => {
  const user = userEvent.setup();
  const onDeleteCycle = vi.fn().mockResolvedValue({ deleted: true, cycleId: 'c-needs' });

  const { unmount } = render(
    <CyclesOverview
      isManager={false}
      cycles={SAMPLE_CYCLES}
      isLoading={false}
      errorMessage={null}
      onCreateCycle={vi.fn()}
      onOpenWorkspace={vi.fn()}
      onOpenTracking={vi.fn()}
      onOpenFinalReport={vi.fn()}
      onOpenResolveDeadline={vi.fn()}
      onDeleteCycle={onDeleteCycle}
    />,
  );
  expect(screen.queryByRole('button', { name: /Delete Nov 2026 Peer Review/ })).not.toBeInTheDocument();
  unmount();

  render(
    <CyclesOverview
      isManager
      cycles={SAMPLE_CYCLES}
      isLoading={false}
      errorMessage={null}
      onCreateCycle={vi.fn()}
      onOpenWorkspace={vi.fn()}
      onOpenTracking={vi.fn()}
      onOpenFinalReport={vi.fn()}
      onOpenResolveDeadline={vi.fn()}
      onDeleteCycle={onDeleteCycle}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Delete Nov 2026 Peer Review' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete review cycle' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete cycle' }));

  expect(onDeleteCycle).toHaveBeenCalledWith('c-needs');
});
