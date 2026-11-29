import type {
  ReviewCycle,
  ReviewCyclePreset,
  ReviewEvidenceTask,
  RevieweeProgress,
  RevieweeTrackingBadge,
  TaskWeight,
} from '@/types';

export const WEIGHT_POINTS: Record<TaskWeight, number> = {
  light: 1,
  normal: 2,
  heavy: 3,
};

export const RATING_LABELS: Record<number, string> = {
  1: 'Needs Improvement',
  2: 'Developing',
  3: 'Meets Expectations',
  4: 'Exceeds Expectations',
  5: 'Outstanding Performance',
};

export const RATING_TONES: Record<number, 'red' | 'amber' | 'klein' | 'green'> = {
  1: 'red',
  2: 'amber',
  3: 'klein',
  4: 'green',
  5: 'green',
};

export function calculateTaskPoints(
  tasks: ReviewEvidenceTask[],
  field: 'selfWeight' | 'managerWeight',
): number {
  return tasks.reduce(
    (sum, task) => sum + (task.status === 'Pending' ? 0 : WEIGHT_POINTS[task[field]]),
    0,
  );
}

/**
 * Overdue is cycle-wide: if the cycle has passed into manager review with pending
 * submissions, every unfinished reviewee is overdue; otherwise they remain In Progress.
 */
export function isCycleOverdue(cycle: ReviewCycle): boolean {
  return cycle.status === 'manager_reviewing' && Boolean(cycle.hasPending);
}

export function isManagerMember(member: RevieweeProgress, currentUserId?: string): boolean {
  return member.role === 'manager' || (Boolean(currentUserId) && member.id === currentUserId);
}

export function hasPendingReviews(member: RevieweeProgress, currentUserId?: string): boolean {
  if (isManagerMember(member, currentUserId)) {
    return member.peersSubmittedCount < member.peers.length;
  }
  return !member.hasSubmittedSelf || member.peersSubmittedCount < member.peers.length;
}

export function resolveRevieweeStatus(
  member: RevieweeProgress,
  cycle: ReviewCycle,
  currentUserId?: string,
): { label: RevieweeTrackingBadge; tone: 'green' | 'klein' | 'amber' | 'ghost' } {
  if (member.isCalibrated) {
    return { label: 'Published', tone: 'green' };
  }
  if (!hasPendingReviews(member, currentUserId)) {
    return { label: 'Ready', tone: 'klein' };
  }
  if (isCycleOverdue(cycle)) {
    return { label: 'Overdue', tone: 'amber' };
  }
  return { label: 'In Progress', tone: 'ghost' };
}

/**
 * Option 1 sort: incomplete targets (`Pending`) appear before completed ones (`Submitted`).
 */
export function sortMemberWorkspaceTargets<T extends { submitted: boolean }>(targets: T[]): T[] {
  return [...targets].sort((a, b) => Number(a.submitted) - Number(b.submitted));
}

/**
 * Option 1 sort for Manager Tracking & Calibration:
 * Rank 0: Pending/In Progress/Overdue -> Rank 1: Ready -> Rank 2: Published.
 */
export function sortManagerReviewees(
  members: RevieweeProgress[],
  currentUserId?: string,
): RevieweeProgress[] {
  const rank = (m: RevieweeProgress): number => {
    if (m.isCalibrated) return 2;
    return hasPendingReviews(m, currentUserId) ? 0 : 1;
  };
  return [...members].sort((a, b) => rank(a) - rank(b));
}

/**
 * Option 1 sort for Final Report switcher: Draft first, Published last.
 */
export function sortFinalReports(members: RevieweeProgress[]): RevieweeProgress[] {
  return [...members].sort((a, b) => Number(a.isCalibrated) - Number(b.isCalibrated));
}

export interface CycleProgressSummary {
  totalTracked: number;
  selfDoneCount: number;
  peerSubmittedTotal: number;
  peerExpectedTotal: number;
  readyCount: number;
  pendingRevieweesCount: number;
  overallPct: number;
}

export function computeCycleProgress(
  members: RevieweeProgress[],
  currentUserId?: string,
): CycleProgressSummary {
  const active = members.filter((m) => !m.excluded);
  const totalTracked = active.length;
  const selfExpectedTotal = active.filter((m) => !isManagerMember(m, currentUserId)).length;
  const selfDoneCount = active.filter(
    (m) => !isManagerMember(m, currentUserId) && m.hasSubmittedSelf,
  ).length;
  let peerExpectedTotal = 0;
  let peerSubmittedTotal = 0;
  let readyCount = 0;
  let pendingRevieweesCount = 0;

  for (const m of active) {
    const pTotal = m.peers.length;
    const pDone = m.peersSubmittedCount;
    peerExpectedTotal += pTotal;
    peerSubmittedTotal += pDone;
    const isReady = isManagerMember(m, currentUserId)
      ? pTotal === 0
        ? true
        : pDone >= pTotal
      : m.hasSubmittedSelf && pDone >= pTotal && pTotal > 0;
    if (isReady) {
      readyCount += 1;
    } else {
      pendingRevieweesCount += 1;
    }
  }

  const totalReq = selfExpectedTotal + peerExpectedTotal;
  const totalDone = selfDoneCount + peerSubmittedTotal;
  const overallPct = totalReq > 0 ? Math.round((totalDone / totalReq) * 100) : 0;

  return {
    totalTracked,
    selfDoneCount,
    peerSubmittedTotal,
    peerExpectedTotal,
    readyCount,
    pendingRevieweesCount,
    overallPct,
  };
}

export function computeDeadlineFromEndDate(endDateIso: string): string {
  if (!endDateIso) return '';
  const dt = new Date(`${endDateIso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  dt.setUTCDate(dt.getUTCDate() + 7);
  return dt.toISOString().slice(0, 10);
}

export function buildCyclePresetDates(
  preset: ReviewCyclePreset,
  fallbackStart: string,
  fallbackEnd: string,
  year = new Date().getFullYear(),
): { startDate: string; endDate: string; deadline: string } {
  const ranges: Record<Exclude<ReviewCyclePreset, 'custom'>, [string, string]> = {
    q1: [`${year}-01-01`, `${year}-03-31`],
    q2: [`${year}-04-01`, `${year}-06-30`],
    q3: [`${year}-07-01`, `${year}-09-30`],
    q4: [`${year}-10-01`, `${year}-12-31`],
    h1: [`${year}-01-01`, `${year}-06-30`],
    h2: [`${year}-07-01`, `${year}-12-31`],
    year: [`${year}-01-01`, `${year}-12-31`],
  };

  if (preset === 'custom') {
    return {
      startDate: fallbackStart,
      endDate: fallbackEnd,
      deadline: computeDeadlineFromEndDate(fallbackEnd),
    };
  }

  const [startDate, endDate] = ranges[preset];
  return {
    startDate,
    endDate,
    deadline: computeDeadlineFromEndDate(endDate),
  };
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
