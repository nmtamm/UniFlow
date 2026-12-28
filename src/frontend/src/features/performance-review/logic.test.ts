import { describe, expect, it } from 'vitest';
import type { ReviewCycle, ReviewEvidenceTask, RevieweeProgress } from '@/types';
import {
  WEIGHT_POINTS,
  buildDefaultCycleDates,
  calculateTaskPoints,
  computeCycleProgress,
  countMemberTasksInPeriod,
  cycleDeadlineInputValue,
  formatCycleDeadline,
  formatCycleTimeSpan,
  resolveRevieweeStatus,
  serializeCycleDeadline,
  sortFinalReports,
  sortManagerReviewees,
  sortMemberTasks,
  sortMemberWorkspaceTargets,
} from './logic';

function makeCycle(overrides: Partial<ReviewCycle> = {}): ReviewCycle {
  return {
    id: 'cycle-q3-2026',
    projectId: 1,
    name: 'Q3 2026 Performance Review',
    timeSpan: '01/07/2026 – 30/09/2026',
    startDate: '2026-07-01',
    endDate: '2026-09-30',
    deadline: '2026-10-07',
    status: 'peer_reviewing',
    targetCount: 4,
    memberSubmitted: false,
    hasPending: true,
    ...overrides,
  };
}

function makeMember(overrides: Partial<RevieweeProgress> = {}): RevieweeProgress {
  return {
    id: 'u_1',
    name: 'Member One',
    excluded: false,
    status: 'normal',
    tasksCount: 3,
    hasSubmittedSelf: false,
    peers: ['u_2', 'u_3'],
    peersSubmittedCount: 0,
    defaultPoints: 5,
    selfCalibratedPoints: null,
    isCalibrated: false,
    stats: { completion: '90%', onTime: '85%' },
    tasks: [],
    selfReportMarkdown: '',
    peerReports: [],
    managerReportMarkdown: '',
    finalRating: null,
    ...overrides,
  };
}

describe('performance review pure logic', () => {
  it('uses the 1/2/3 pt task weight scale', () => {
    expect(WEIGHT_POINTS).toEqual({ light: 1, normal: 2, heavy: 3 });
    const tasks: ReviewEvidenceTask[] = [
      {
        id: 1,
        title: 'Task A',
        status: 'On-Time',
        selfWeight: 'light',
        managerWeight: 'normal',
        deadline: '2026-09-01',
        completionTime: '2026-09-01',
        managerReview: 'Good',
      },
      {
        id: 2,
        title: 'Task B',
        status: 'On-Time',
        selfWeight: 'heavy',
        managerWeight: 'heavy',
        deadline: '2026-09-02',
        completionTime: '2026-09-02',
        managerReview: 'Great',
      },
      {
        id: 3,
        title: 'Task C (Pending)',
        status: 'Pending',
        selfWeight: 'heavy',
        managerWeight: 'heavy',
        deadline: '2026-09-05',
        completionTime: 'On Going',
        managerReview: '',
      },
    ];
    expect(calculateTaskPoints(tasks, 'selfWeight')).toBe(4);
    expect(calculateTaskPoints(tasks, 'managerWeight')).toBe(5);
  });

  it('applies Overdue at the cycle level rather than per low_tasks member', () => {
    const activeCycle = makeCycle({ status: 'peer_reviewing', hasPending: true });
    const overdueCycle = makeCycle({ status: 'manager_reviewing', hasPending: true });

    const lowTasksMember = makeMember({
      id: 'u_hau',
      status: 'low_tasks',
      hasSubmittedSelf: false,
      peersSubmittedCount: 0,
    });
    const normalMember = makeMember({
      id: 'u_phat',
      status: 'normal',
      hasSubmittedSelf: true,
      peersSubmittedCount: 1,
    });

    expect(resolveRevieweeStatus(lowTasksMember, activeCycle).label).toBe('In Progress');
    expect(resolveRevieweeStatus(normalMember, activeCycle).label).toBe('In Progress');

    expect(resolveRevieweeStatus(lowTasksMember, overdueCycle).label).toBe('Overdue');
    expect(resolveRevieweeStatus(normalMember, overdueCycle).label).toBe('Overdue');
  });

  it('sorts pending/draft items first and submitted/published items last across Screens 3, 4, 5', () => {
    const s3Sorted = sortMemberWorkspaceTargets([
      { id: 'self', submitted: true },
      { id: 'u_phat', submitted: false },
      { id: 'u_hau', submitted: false },
    ]);
    expect(s3Sorted.map((x) => x.id)).toEqual(['u_phat', 'u_hau', 'self']);

    const published = makeMember({
      id: 'pub',
      hasSubmittedSelf: true,
      peersSubmittedCount: 2,
      isCalibrated: true,
    });
    const ready = makeMember({
      id: 'ready',
      hasSubmittedSelf: true,
      peersSubmittedCount: 2,
      isCalibrated: false,
    });
    const pending = makeMember({
      id: 'pending',
      hasSubmittedSelf: false,
      peersSubmittedCount: 1,
      isCalibrated: false,
    });

    expect(sortManagerReviewees([published, ready, pending]).map((m) => m.id)).toEqual([
      'pending',
      'ready',
      'pub',
    ]);
    expect(sortFinalReports([published, ready, pending]).map((m) => m.id)).toEqual([
      'ready',
      'pending',
      'pub',
    ]);
  });

  it('computes cycle progress accurately', () => {
    const summary = computeCycleProgress([
      makeMember({ id: 'a', hasSubmittedSelf: true, peers: ['b', 'c'], peersSubmittedCount: 2 }),
      makeMember({ id: 'b', hasSubmittedSelf: false, peers: ['a'], peersSubmittedCount: 0 }),
      makeMember({ id: 'excluded', excluded: true, hasSubmittedSelf: false, peers: ['a'] }),
    ]);
    expect(summary).toEqual({
      totalTracked: 2,
      selfDoneCount: 1,
      peerSubmittedTotal: 2,
      peerExpectedTotal: 3,
      readyCount: 1,
      pendingRevieweesCount: 1,
      overallPct: 60,
    });
  });

  it.each([
    {
      name: 'across New Year',
      now: new Date(2027, 0, 1),
      startDate: '2026-11-30',
      endDate: '2026-12-31',
      deadline: '2027-01-14T23:59',
    },
    {
      name: 'after a non-leap February',
      now: new Date(2026, 3, 1),
      startDate: '2026-02-28',
      endDate: '2026-03-31',
      deadline: '2026-04-14T23:59',
    },
    {
      name: 'after a leap February',
      now: new Date(2028, 3, 1),
      startDate: '2028-02-29',
      endDate: '2028-03-31',
      deadline: '2028-04-14T23:59',
    },
  ])('computes default cycle dates $name', ({ now, startDate, endDate, deadline }) => {
    expect(buildDefaultCycleDates(now)).toEqual({
      startDate,
      endDate,
      deadline,
    });
  });

  it('round trips a deadline near local midnight and interprets legacy dates as Vietnam time', () => {
    const utcDeadline = new Date(2026, 11, 20, 0, 15).toISOString();
    expect(serializeCycleDeadline('2026-12-20T00:15')).toBe(utcDeadline);
    expect(cycleDeadlineInputValue(utcDeadline)).toBe('2026-12-20T00:15');
    expect(formatCycleDeadline(utcDeadline)).toBe('Dec 20th, 2026 · 00:15');
    expect(formatCycleTimeSpan('06/11/2026 – 05/12/2026')).toBe('Nov 6th – Dec 5th, 2026');
    expect(formatCycleTimeSpan('2026-12-01 – 2027-01-15')).toBe('Dec 1st, 2026 – Jan 15th, 2027');
    expect(cycleDeadlineInputValue('2026-12-20')).toBe(
      cycleDeadlineInputValue('2026-12-20T16:59:00Z'),
    );
    expect(serializeCycleDeadline('')).toBe('');
  });

  it('handles manager review flow without self-review', () => {
    const cycle = makeCycle({ status: 'peer_reviewing', hasPending: false });
    const manager = makeMember({
      id: 'mgr',
      role: 'manager',
      hasSubmittedSelf: false,
      peers: ['u_1', 'u_2'],
      peersSubmittedCount: 2,
    });
    // Manager has NOT submitted self, but all peers submitted -> Ready!
    expect(resolveRevieweeStatus(manager, cycle)).toEqual({
      label: 'Ready',
      tone: 'klein',
    });

    const summary = computeCycleProgress([
      manager,
      makeMember({ id: 'u_1', role: 'member', hasSubmittedSelf: true, peers: ['mgr'], peersSubmittedCount: 1 }),
    ]);
    // selfExpectedTotal only includes u_1 (1), not mgr!
    // Total req = 1 (self) + 3 (peers) = 4. Total done = 1 (self) + 3 (peers) = 4 -> 100%!
    expect(summary.readyCount).toBe(2);
    expect(summary.pendingRevieweesCount).toBe(0);
    expect(summary.overallPct).toBe(100);
  });

  it('sorts member tasks by oldest, newest, on-time first, and pending first', () => {
    const tasks: ReviewEvidenceTask[] = [
      {
        id: 1,
        title: 'Late mid',
        status: 'Late',
        selfWeight: 'normal',
        managerWeight: 'normal',
        deadline: '2026-11-20',
        completionTime: '2026-11-22',
        managerReview: '',
      },
      {
        id: 2,
        title: 'Pending newest',
        status: 'Pending',
        selfWeight: 'light',
        managerWeight: 'light',
        deadline: '2026-11-28',
        completionTime: '—',
        managerReview: '',
      },
      {
        id: 3,
        title: 'On-time oldest',
        status: 'On-Time',
        selfWeight: 'heavy',
        managerWeight: 'heavy',
        deadline: '2026-11-12',
        completionTime: '2026-11-11',
        managerReview: '',
      },
    ];

    expect(sortMemberTasks(tasks, 'oldest').map((t) => t.id)).toEqual([3, 1, 2]);
    expect(sortMemberTasks(tasks, 'newest').map((t) => t.id)).toEqual([2, 1, 3]);
    expect(sortMemberTasks(tasks, 'on_time_first').map((t) => t.id)).toEqual([3, 1, 2]);
    expect(sortMemberTasks(tasks, 'pending_first').map((t) => t.id)).toEqual([2, 1, 3]);
  });

  it('counts non-personal tasks assigned to a member within [startDate, endDate]', () => {
    const tasks = [
      { assigneeId: 10, dueDate: '2026-11-01T10:00:00Z', isPersonal: false },
      { assigneeId: 10, dueDate: '2026-11-15', isPersonal: false },
      { assigneeId: 10, dueDate: '2026-11-20T18:00:00Z', isPersonal: true },
      { assigneeId: 10, dueDate: '2026-12-01T10:00:00Z', isPersonal: false },
      { assigneeId: 11, dueDate: '2026-11-10T10:00:00Z', isPersonal: false },
      { assigneeId: null, dueDate: '2026-11-10T10:00:00Z', isPersonal: false },
    ];

    expect(countMemberTasksInPeriod(tasks, 10, '2026-11-01', '2026-11-30')).toBe(2);
    expect(countMemberTasksInPeriod(tasks, 11, '2026-11-01', '2026-11-30')).toBe(1);
    expect(countMemberTasksInPeriod(tasks, 10, '2026-12-02', '2026-12-01')).toBe(0);
  });
});


it('prioritizes cycle validation errors in form order', async () => {
  const { validateCreateCycle } = await import('./logic');
  const input = { name: ' ', startDate: '2099-02-02', endDate: '2099-02-01', deadline: '2099-02-05T12:00', metrics: [], includedCount: 0 };
  expect(validateCreateCycle(input)).toMatch(/cycle name/i);
  expect(validateCreateCycle({ ...input, name: 'Review' })).toMatch(/end date/i);
  expect(validateCreateCycle({ ...input, name: 'Review', endDate: '2099-02-02' })).toMatch(/metric/i);
  expect(validateCreateCycle({ ...input, name: 'Review', endDate: '2099-02-02', metrics: ['completion_rate'] })).toMatch(/reviewee/i);
});
