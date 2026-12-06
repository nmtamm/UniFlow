import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { PeerEvaluationReport, RevieweeProgress, SendCycleReminderPayload } from '@/types';
import { ManagerCalibration } from './ManagerCalibration';

function pendingPeer(reviewerId: string, reviewerName: string): PeerEvaluationReport {
  return { reviewerId, reviewerName, submitted: false, submittedAt: null, markdown: '' };
}

function renderCalibration(peerReports: PeerEvaluationReport[]) {
  const onSendReminder = vi.fn<(payload: SendCycleReminderPayload) => Promise<void>>();
  onSendReminder.mockResolvedValue(undefined);
  const reviewee: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'no_tasks',
    tasksCount: 0,
    hasSubmittedSelf: true,
    peers: peerReports.map((peer) => peer.reviewerId),
    peersSubmittedCount: 0,
    defaultPoints: 0,
    selfCalibratedPoints: null,
    isCalibrated: false,
    stats: { completion: '0%', onTime: 'N/A' },
    tasks: [],
    selfReportMarkdown: '',
    peerReports,
    managerReportMarkdown: '',
    finalRating: null,
  };
  render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-test',
          projectId: 1,
          name: 'Quarterly review',
          timeSpan: 'Jan – Mar',
          startDate: '2027-01-01',
          endDate: '2027-03-31',
          deadline: '2027-04-19',
          status: 'manager_reviewing',
          targetCount: 1,
          memberSubmitted: false,
          hasPending: true,
        },
        reviewees: [reviewee],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={onSendReminder}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );
  return onSendReminder;
}

it('shows the manager’s pending peer review without offering any way to remind themself', async () => {
  const user = userEvent.setup();
  const onSendReminder = renderCalibration([pendingPeer('4', 'Manager Pat')]);

  await user.click(screen.getByRole('button', { name: /Peer Review Reports/ }));

  expect(screen.getByText('Manager Pat')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Remind/ })).not.toBeInTheDocument();
  expect(onSendReminder).not.toHaveBeenCalled();
});

it('sends reminders to the other reviewer from the bulk, reviewee, and individual buttons', async () => {
  const user = userEvent.setup();
  const onSendReminder = renderCalibration([
    pendingPeer('4', 'Manager Pat'),
    pendingPeer('3', 'Sam'),
  ]);
  const team = within(screen.getByRole('region', { name: 'Cycle Tracking and Team Reviewees' }));
  await user.click(team.getByRole('button', { name: 'Remind All Pending (1)' }));
  await user.click(team.getByRole('button', { name: 'Remind' }));
  await user.click(screen.getByRole('button', { name: /Peer Review Reports/ }));
  const evidence = within(screen.getByRole('region', { name: 'Calibration Evidence' }));
  await user.click(evidence.getByRole('button', { name: 'Remind' }));

  expect(onSendReminder.mock.calls.map(([payload]) => payload)).toEqual(
    ['all_pending', 'reviewee', 'reviewer'].map((scope) => ({
      projectId: 1,
      cycleId: 'cycle-test',
      scope,
      targets: [{ revieweeId: '2', reviewerId: '3', reviewType: 'peer' }],
    })),
  );
});
