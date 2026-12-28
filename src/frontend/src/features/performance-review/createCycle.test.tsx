import { pickDateTime } from './pickerTestUtils';
import type { ReactNode } from 'react';
import { CreateCycleModal } from './CreateCycleModal';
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

it('reveals the first validation hint when the disabled launch control is touched', () => {
  render(<CreateCycleModal members={[]} onLaunch={vi.fn()} onClose={vi.fn()} isSubmitting={false} />);
  const wrapper = screen.getByRole('group', { name: 'Launch Review Cycle' });
  fireEvent.pointerDown(wrapper, { pointerType: 'touch' });
  expect(wrapper).toHaveFocus();
  expect(wrapper).toHaveAccessibleDescription('Please enter a cycle name.');
  expect(screen.getByRole('button', { name: 'Launch Review Cycle' })).toBeDisabled();
});

it('opens below and scrolls the form to reveal Done when neither side fits', async () => {
  const user = userEvent.setup();
  render(<CreateCycleModal members={[]} onLaunch={vi.fn()} onClose={vi.fn()} isSubmitting={false} />);
  const trigger = screen.getByLabelText(/Submission Deadline/);
  const body = trigger.closest<HTMLElement>('.create-cycle-body')!;
  Object.defineProperties(body, { clientHeight: { value: 550 }, clientWidth: { value: 760 } });
  vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 760, 550));
  const anchor = trigger.parentElement!;
  vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(24, 350 - body.scrollTop, 712, 34),
  );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('dtp-popover') ? 340 : 0;
  });
  await user.click(trigger);
  const done = screen.getByRole('button', { name: 'Done' });
  const calendar = done.closest<HTMLElement>('.dtp-popover')!;
  const field = anchor.getBoundingClientRect();
  const top = field.top + parseFloat(calendar.style.top);
  expect(body.scrollTop).toBeGreaterThan(0);
  expect(top).toBeGreaterThan(field.bottom);
  expect(top + calendar.offsetHeight).toBeLessThanOrEqual(650);
  expect(calendar).toContainElement(document.activeElement as HTMLElement);
  await user.click(done);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

it('opens a fresh cycle form with local dates and submits the edited deadline independently', async () => {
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
  vi.spyOn(api.projects, 'listMembers').mockResolvedValue([
    { id: 10, name: 'hdhphat', fullName: 'hdhphat', initials: 'HD', avatarColor: '#4361ee' },
  ]);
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
  const nameInput = dialog.getByLabelText('Cycle Name');
  expect(nameInput).toHaveValue('');
  expect(nameInput).toHaveAttribute('placeholder', 'e.g. Q4 2026 Performance Review');
  expect(dialog.getByRole('button', { name: 'Launch Review Cycle' })).toBeDisabled();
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

  await user.type(dialog.getByLabelText('Cycle Name'), 'Performance Review Cycle');
  await pickDateTime(user, deadline, deadlineLocal);
  await pickDateTime(user, dialog.getByLabelText('Start Date'), '2026-11-06');
  await pickDateTime(user, dialog.getByLabelText('End Date'), '2026-12-05');
  expect(deadline).toHaveTextContent('Dec 25, 2026, 14:35');

  await user.click(dialog.getByRole('button', { name: 'Launch Review Cycle' }));
  await waitFor(() => {
    expect(create).toHaveBeenCalledExactlyOnceWith(7, 1, {
      name: 'Performance Review Cycle',
      startDate: '2026-11-06',
      endDate: '2026-12-05',
      deadline: deadlineUtc,
      metrics: ['completion_rate', 'on_time_rate', 'calibrated_points'],
      assignments: [{ revieweeId: '10', peerIds: [], excluded: false }],
    });
  });
  await user.click(await screen.findByRole('button', { name: 'Return to cycle overview' }));
  expect(await screen.findByText('Dec 25th, 2026 · 14:35')).toBeInTheDocument();
});

it('disables launching and shows an error when the cycle has no assignees', async () => {
  vi.spyOn(api.performanceReview, 'listPerformanceCycles').mockResolvedValue([]);
  vi.spyOn(api.projects, 'listMembers').mockResolvedValue([
    { id: 10, name: 'hdhphat', fullName: 'hdhphat', initials: 'HD', avatarColor: '#4361ee' },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <PerformanceReviewPage />
    </QueryClientProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Create Review Cycle' }));
  const dialog = within(screen.getByRole('dialog'));
  const launchBtn = dialog.getByRole('button', { name: 'Launch Review Cycle' });
  expect(launchBtn).toBeDisabled();
  await user.type(dialog.getByLabelText('Cycle Name'), 'Q4 Review');
  expect(launchBtn).toBeEnabled();
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();

  await user.click(dialog.getByRole('button', { name: 'Exclude' }));
  expect(launchBtn).toBeDisabled();
  expect(dialog.getByRole('alert')).toHaveTextContent('A cycle cannot be empty.');

  await user.click(dialog.getByRole('button', { name: 'Include' }));
  expect(launchBtn).toBeEnabled();
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
});

it('excludes the project manager from the peer reviewers list', async () => {
  vi.spyOn(api.performanceReview, 'listPerformanceCycles').mockResolvedValue([]);
  vi.spyOn(api.projects, 'listMembers').mockResolvedValue([
    { id: 7, name: 'ManagerUser', fullName: 'ManagerUser', initials: 'MU', avatarColor: '#4361ee' },
    { id: 10, name: 'hdhphat', fullName: 'hdhphat', initials: 'HD', avatarColor: '#10b981' },
    { id: 11, name: 'tthau', fullName: 'tthau', initials: 'TT', avatarColor: '#f59e0b' },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <PerformanceReviewPage />
    </QueryClientProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Create Review Cycle' }));
  const dialog = within(screen.getByRole('dialog'));
  const triggers = dialog.getAllByRole('button', { name: /Select reviewers/ });
  // Open peer dropdown for hdhphat (second row)
  await user.click(triggers[1]);
  const popover = document.querySelector('.reviewer-popover') as HTMLElement;
  expect(within(popover).queryByText('ManagerUser')).not.toBeInTheDocument();
  expect(within(popover).getByText('tthau')).toBeInTheDocument();
});

it('rejects deadlines on/before End Date or <= current time, shakes, and clears to placeholder', async () => {
  vi.setSystemTime(new Date(2026, 11, 8, 21, 51));
  vi.spyOn(api.performanceReview, 'listPerformanceCycles').mockResolvedValue([]);
  vi.spyOn(api.projects, 'listMembers').mockResolvedValue([
    { id: 10, name: 'hdhphat', fullName: 'hdhphat', initials: 'HD', avatarColor: '#10b981' },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <PerformanceReviewPage />
    </QueryClientProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Create Review Cycle' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText('Cycle Name'), 'Q4 Review');
  const deadline = dialog.getByLabelText(/Submission Deadline/);
  // Default endDate is 2026-12-07, default deadline is 2026-12-21T23:59
  expect(deadline).toHaveTextContent('Dec 21, 2026, 23:59');

  const shaking = () => deadline.closest('.dtp');
  const openDeadline = async () => {
    await user.click(deadline);
    return within(document.querySelector('.dtp-popover') as HTMLElement);
  };

  // 1) End Date 2026-12-08; choosing a violating day only edits a draft: no shake, no error yet
  await pickDateTime(user, dialog.getByLabelText('End Date'), '2026-12-08');
  let pop = await openDeadline();
  await user.click(pop.getByRole('button', { name: 'Dec 8, 2026' }));
  expect(shaking()).not.toHaveClass('dtp-shaking');
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();

  // Pressing Done commits the violating value: rejected, shakes, resets field to -- --, ----, --:--
  await user.click(pop.getByRole('button', { name: 'Done' }));
  expect(deadline).toHaveTextContent('-- --, ----, --:--');
  expect(dialog.getByRole('alert')).toHaveTextContent('2026-12-09 00:00');
  expect(shaking()).toHaveClass('dtp-shaking');
  expect(dialog.getByRole('button', { name: 'Launch Review Cycle' })).toBeDisabled();
  await waitFor(() => expect(shaking()).not.toHaveClass('dtp-shaking'), { timeout: 1000 });

  // 00:00 on the day after End Date is allowed and re-enables Launch
  await pickDateTime(user, deadline, '2026-12-09T00:00');
  expect(deadline).toHaveTextContent('Dec 9, 2026, 00:00');
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Launch Review Cycle' })).toBeEnabled();

  // 2) Not later than the current time (2026-12-08 21:51) is rejected only after Done
  await pickDateTime(user, dialog.getByLabelText('End Date'), '2026-12-07');
  pop = await openDeadline();
  await user.click(pop.getByRole('button', { name: 'Dec 8, 2026' }));
  await user.click(within(pop.getByRole('listbox', { name: 'Hour' })).getByRole('option', { name: '21' }));
  await user.click(within(pop.getByRole('listbox', { name: 'Minute' })).getByRole('option', { name: '51' }));
  expect(shaking()).not.toHaveClass('dtp-shaking');
  await user.click(pop.getByRole('button', { name: 'Done' }));
  expect(deadline).toHaveTextContent('-- --, ----, --:--');
  expect(dialog.getByRole('alert')).toHaveTextContent('2026-12-08 21:51');
  expect(shaking()).toHaveClass('dtp-shaking');
  expect(dialog.getByRole('button', { name: 'Launch Review Cycle' })).toBeDisabled();
});


