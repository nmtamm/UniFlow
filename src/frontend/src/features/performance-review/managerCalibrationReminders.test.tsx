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
          status: 'peer_reviewing',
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

  await user.click(screen.getByRole('tab', { name: 'Manager Pat' }));

  expect(screen.getByRole('tabpanel')).toHaveTextContent('Manager Pat');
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
  await user.click(screen.getByRole('tab', { name: 'Sam' }));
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

it('hides official report editor during peer_reviewing and requires warning confirmation to finish early', async () => {
  const user = userEvent.setup();
  const onFinishPeerReview = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const reviewee: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 3,
    hasSubmittedSelf: true,
    peers: [],
    peersSubmittedCount: 0,
    defaultPoints: 5,
    selfCalibratedPoints: 5,
    isCalibrated: false,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [],
    selfReportMarkdown: 'Self evaluation',
    peerReports: [],
    managerReportMarkdown: '',
    finalRating: null,
  };

  render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-peer',
          projectId: 1,
          name: 'Active cycle',
          timeSpan: 'Jan – Mar',
          startDate: '2027-01-01',
          endDate: '2027-03-31',
          deadline: '2027-04-19T16:59:00.000Z',
          status: 'peer_reviewing',
          targetCount: 1,
          memberSubmitted: false,
          hasPending: true,
        },
        reviewees: [reviewee],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onFinishPeerReview={onFinishPeerReview}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.queryByRole('button', { name: /Finalize review for/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Finish Peer Review Phase' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/no longer be able to submit or edit/i);
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(onFinishPeerReview).toHaveBeenCalledTimes(1);
});

it('hides Remind buttons, shows Extend Deadline, and unlocks Manager Calibration with Self-Evaluation in manager_reviewing', async () => {
  const user = userEvent.setup();
  const onExtendDeadline = vi.fn();
  const reviewee: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 1,
    hasSubmittedSelf: false,
    peers: ['3'],
    peersSubmittedCount: 0,
    defaultPoints: 2,
    selfCalibratedPoints: 3,
    isCalibrated: false,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [
      {
        id: 11,
        title: 'Ship API validation',
        status: 'On-Time',
        selfWeight: 'heavy',
        selfWeightReviewed: true,
        managerWeight: 'normal',
        deadline: '2027-03-10',
        completionTime: '2027-03-09',
        managerReview: 'Solid validation.',
      },
    ],
    selfReportMarkdown: '',
    peerReports: [pendingPeer('3', 'Sam')],
    managerReportMarkdown: '',
    finalRating: null,
  };

  render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-mgr',
          projectId: 1,
          name: 'Manager review cycle',
          timeSpan: 'Jan – Mar',
          startDate: '2027-01-01',
          endDate: '2027-03-31',
          deadline: '2027-04-19T16:59:00.000Z',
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
      onExtendDeadline={onExtendDeadline}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.queryByRole('button', { name: /Remind/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Extend Deadline' }));
  expect(onExtendDeadline).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole('button', { name: /Ship API validation/ }));
  expect(screen.getByText('Self: heavy')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Manager weight calibration' })).toBeInTheDocument();
});

it('hides comparison and shows Default Points when the manager views their own reviewee entry', async () => {
  const user = userEvent.setup();
  const managerSelf: RevieweeProgress = {
    id: '4',
    name: 'Manager Pat',
    role: 'manager',
    excluded: false,
    status: 'normal',
    tasksCount: 1,
    hasSubmittedSelf: true,
    peers: ['3'],
    peersSubmittedCount: 1,
    defaultPoints: 2,
    selfCalibratedPoints: 2,
    isCalibrated: false,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [
      {
        id: 21,
        title: 'Coordinate milestone review',
        status: 'On-Time',
        selfWeight: 'normal',
        managerWeight: 'normal',
        deadline: '2027-03-10',
        completionTime: '2027-03-09',
        managerReview: 'On track.',
      },
    ],
    selfReportMarkdown: '',
    peerReports: [pendingPeer('3', 'Sam')],
    managerReportMarkdown: '',
    finalRating: null,
  };

  render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-self-mgr',
          projectId: 1,
          name: 'Active cycle',
          timeSpan: 'Jan – Mar',
          startDate: '2027-01-01',
          endDate: '2027-03-31',
          deadline: '2027-04-19T16:59:00.000Z',
          status: 'peer_reviewing',
          targetCount: 1,
          memberSubmitted: true,
          hasPending: true,
        },
        reviewees: [managerSelf],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.getByText('Default Points')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Coordinate milestone review/ }));
  expect(screen.queryByText(/^Self: (normal|heavy|light|Not rated)$/)).not.toBeInTheDocument();
  expect(screen.queryByText('Self: heavy')).not.toBeInTheDocument();
});

it('enforces 50 non-space chars and requires confirmation before finalizing a member review', async () => {
  const user = userEvent.setup();
  const onPublishReview = vi.fn().mockResolvedValue(undefined);
  const reviewee: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 1,
    hasSubmittedSelf: true,
    peers: [],
    peersSubmittedCount: 0,
    defaultPoints: 2,
    selfCalibratedPoints: 2,
    isCalibrated: false,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [],
    selfReportMarkdown: 'Self review notes',
    peerReports: [],
    managerReportMarkdown: '',
    finalRating: null,
  };

  render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-finalize',
          projectId: 1,
          name: 'Manager review cycle',
          timeSpan: 'Jan – Mar',
          startDate: '2027-01-01',
          endDate: '2027-03-31',
          deadline: '2027-04-19T16:59:00.000Z',
          status: 'manager_reviewing',
          targetCount: 1,
          memberSubmitted: true,
          hasPending: false,
        },
        reviewees: [reviewee],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={onPublishReview}
    />,
  );

  const finalizeBtn = screen.getByRole('button', { name: 'Finalize review for Alex' });
  expect(finalizeBtn).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('0/50 non-space chars minimum');

  const editor = screen.getByPlaceholderText('Write official manager performance evaluation...');
  await user.type(editor, 'A'.repeat(50));
  expect(finalizeBtn).toBeEnabled();

  await user.click(finalizeBtn);
  expect(onPublishReview).not.toHaveBeenCalled();
  expect(screen.getByText('Finalize Review for Alex?')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(onPublishReview).toHaveBeenCalledWith('2', 4, 'A'.repeat(50));
});

it('gates Finalize Cycle until all reviewees are calibrated and requires confirmation', async () => {
  const user = userEvent.setup();
  const onCompleteCycle = vi.fn().mockResolvedValue(undefined);
  const calibratedMember: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 1,
    hasSubmittedSelf: true,
    peers: [],
    peersSubmittedCount: 0,
    defaultPoints: 2,
    selfCalibratedPoints: 2,
    isCalibrated: true,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [],
    selfReportMarkdown: 'Self review notes',
    peerReports: [],
    managerReportMarkdown: 'Official report text '.repeat(4),
    finalRating: 5,
  };
  const pendingMember: RevieweeProgress = {
    ...calibratedMember,
    id: '3',
    name: 'Sam',
    isCalibrated: false,
    managerReportMarkdown: '',
    finalRating: null,
  };

  const { rerender } = render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-complete-gate',
          projectId: 1,
          name: 'Q4 Calibration',
          timeSpan: 'Oct – Dec',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
          deadline: '2027-01-15T16:59:00.000Z',
          status: 'manager_reviewing',
          targetCount: 2,
          memberSubmitted: true,
          hasPending: false,
        },
        reviewees: [calibratedMember, pendingMember],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onCompleteCycle={onCompleteCycle}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  const blockedBtn = screen.getByRole('button', { name: 'Finalize Cycle (1/2)' });
  expect(blockedBtn).toBeDisabled();
  expect(blockedBtn).toHaveAttribute('title', 'Remaining reviews: Sam');

  rerender(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-complete-gate',
          projectId: 1,
          name: 'Q4 Calibration',
          timeSpan: 'Oct – Dec',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
          deadline: '2027-01-15T16:59:00.000Z',
          status: 'manager_reviewing',
          targetCount: 2,
          memberSubmitted: true,
          hasPending: false,
        },
        reviewees: [calibratedMember, { ...pendingMember, isCalibrated: true, finalRating: 4 }],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onCompleteCycle={onCompleteCycle}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  const readyBtn = screen.getByRole('button', { name: 'Finalize Cycle' });
  expect(readyBtn).toBeEnabled();
  await user.click(readyBtn);
  expect(onCompleteCycle).not.toHaveBeenCalled();
  expect(screen.getByText('Finalize Review Cycle?')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(onCompleteCycle).toHaveBeenCalledTimes(1);
});

it('locks finalized member reviews in preview until Edit Review is clicked and locks completed cycles', async () => {
  const user = userEvent.setup();
  const savedReport = 'Official evaluation covering sprint delivery, quality, and leadership.';
  const calibratedMember: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 1,
    hasSubmittedSelf: true,
    peers: [],
    peersSubmittedCount: 0,
    defaultPoints: 2,
    selfCalibratedPoints: 2,
    isCalibrated: true,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [],
    selfReportMarkdown: 'Self review notes',
    peerReports: [],
    managerReportMarkdown: savedReport,
    finalRating: 5,
  };

  const { rerender } = render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-preview-lock',
          projectId: 1,
          name: 'Q4 Calibration',
          timeSpan: 'Oct – Dec',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
          deadline: '2027-01-15T16:59:00.000Z',
          status: 'manager_reviewing',
          targetCount: 1,
          memberSubmitted: true,
          hasPending: false,
        },
        reviewees: [calibratedMember],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.queryByPlaceholderText('Write official manager performance evaluation...')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Generate new report' })).not.toBeInTheDocument();
  expect(screen.getByText('5 · Outstanding Performance')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Edit Review' }));
  const editor = screen.getByPlaceholderText('Write official manager performance evaluation...');
  expect(editor).toHaveValue(savedReport);
  expect(screen.getByRole('button', { name: 'Generate new report' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Update review for Alex' })).toBeInTheDocument();

  await user.type(editor, ' Extra edit');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByPlaceholderText('Write official manager performance evaluation...')).not.toBeInTheDocument();
  expect(screen.getByText(savedReport)).toBeInTheDocument();

  rerender(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-preview-lock',
          projectId: 1,
          name: 'Q4 Calibration',
          timeSpan: 'Oct – Dec',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
          deadline: '2027-01-15T16:59:00.000Z',
          status: 'completed',
          targetCount: 1,
          memberSubmitted: true,
          hasPending: false,
        },
        reviewees: [calibratedMember],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.queryByRole('button', { name: 'Edit Review' })).not.toBeInTheDocument();
  expect(screen.queryByPlaceholderText('Write official manager performance evaluation...')).not.toBeInTheDocument();
});

it('locks manager weight calibration when reviewee is finalized and unlocks after Edit Review', async () => {
  const user = userEvent.setup();
  const onUpdateManagerWeight = vi.fn().mockResolvedValue(undefined);
  const calibratedMember: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 1,
    hasSubmittedSelf: true,
    peers: [],
    peersSubmittedCount: 0,
    defaultPoints: 2,
    selfCalibratedPoints: 2,
    isCalibrated: true,
    stats: { completion: '100%', onTime: '100%' },
    tasks: [
      {
        id: 11,
        title: 'Ship API validation',
        status: 'On-Time',
        selfWeight: 'normal',
        managerWeight: 'normal',
        deadline: '2027-03-10',
        completionTime: '2027-03-09',
        managerReview: 'Solid validation.',
      },
    ],
    selfReportMarkdown: 'Self review notes',
    peerReports: [],
    managerReportMarkdown: 'Official evaluation covering sprint delivery, quality, and leadership.',
    finalRating: 5,
  };

  render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: {
          id: 'cycle-weight-lock',
          projectId: 1,
          name: 'Q4 Calibration',
          timeSpan: 'Oct – Dec',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
          deadline: '2027-01-15T16:59:00.000Z',
          status: 'manager_reviewing',
          targetCount: 1,
          memberSubmitted: true,
          hasPending: false,
        },
        reviewees: [calibratedMember],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={onUpdateManagerWeight}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  await user.click(screen.getByRole('button', { name: /Ship API validation/ }));
  const weightGroup = screen.getByRole('group', { name: 'Manager weight calibration' });
  await user.click(within(weightGroup).getByRole('button', { name: /Heavy/ }));

  expect(onUpdateManagerWeight).not.toHaveBeenCalled();
  expect(within(weightGroup).getByRole('button', { name: /Heavy/ })).toBeDisabled();

  await user.click(screen.getByRole('button', { name: 'Edit Review' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await user.click(within(weightGroup).getByRole('button', { name: /Heavy/ }));
  expect(onUpdateManagerWeight).toHaveBeenCalledWith('2', 11, 'heavy');
});

it('transitions cleanly from empty reviewees to populated reviewees without hook-order crash', () => {
  const baseCycle = {
    id: 'cycle-mgr-hydrate',
    projectId: 1,
    name: 'First Session Calibration',
    timeSpan: 'Jan – Mar',
    startDate: '2027-01-01',
    endDate: '2027-03-31',
    deadline: '2027-04-19T16:59:00.000Z',
    status: 'peer_reviewing' as const,
    targetCount: 1,
    memberSubmitted: false,
    hasPending: true,
  };

  const reviewee: RevieweeProgress = {
    id: '2',
    name: 'Alex',
    excluded: false,
    status: 'normal',
    tasksCount: 0,
    hasSubmittedSelf: false,
    peers: [],
    peersSubmittedCount: 0,
    defaultPoints: 0,
    selfCalibratedPoints: 0,
    isCalibrated: false,
    stats: { completion: '0%', onTime: 'N/A' },
    tasks: [],
    selfReportMarkdown: '',
    peerReports: [],
    managerReportMarkdown: '',
    finalRating: null,
  };

  const { rerender } = render(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: baseCycle,
        reviewees: [],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.getByText('No active reviewees in this cycle.')).toBeInTheDocument();

  rerender(
    <ManagerCalibration
      projectId={1}
      currentUserId="4"
      snapshot={{
        cycle: baseCycle,
        reviewees: [reviewee],
        pendingReviewers: [],
        memberAssignments: [],
      }}
      onReturnOverview={vi.fn()}
      onSendReminder={vi.fn()}
      onUpdateManagerWeight={vi.fn()}
      onGenerateAiReport={vi.fn()}
      onPublishReview={vi.fn()}
    />,
  );

  expect(screen.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
});
