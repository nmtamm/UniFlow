import type {
  ReviewCycle,
  ReviewEvidenceTask,
  RevieweeProgress,
  RevieweeTrackingBadge,
  TaskWeight,
} from '@/types';
import { addDays, parseDate, toIsoDate } from '@/utils/date';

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

export function buildDefaultCycleDates(now = new Date()) {
  const endDate = addDays(toIsoDate(now), -1);
  const end = parseDate(endDate);
  const start = new Date(end.getFullYear(), end.getMonth(), 0);
  start.setDate(Math.min(end.getDate(), start.getDate()));

  return {
    startDate: toIsoDate(start),
    endDate,
    deadline: `${addDays(endDate, 14)}T23:59`,
  };
}

function localMinute(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${toIsoDate(date)}T${hours}:${minutes}`;
}

/**
 * Validates Submission Deadline (`YYYY-MM-DDTHH:mm`):
 * - Must be at least 00:00 on the day after `endDate`.
 * - Must be strictly later than the current local minute.
 */
export function validateCycleDeadline(
  deadline: string,
  endDate: string,
  now = new Date(),
): string | null {
  if (!deadline) return 'Submission deadline is required.';
  if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    const minDate = addDays(endDate, 1);
    if (deadline < `${minDate}T00:00`) {
      return `Submission deadline must be at least ${minDate} 00:00 (after End Date).`;
    }
  }
  const nowMinute = localMinute(now);
  if (deadline <= nowMinute) {
    return `Submission deadline must be later than current time (${nowMinute.replace('T', ' ')}).`;
  }
  return null;
}

export function cycleDeadlineInputValue(deadline: string): string {
  const date = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? `${deadline}T23:59:00+07:00` : deadline,
  );
  return Number.isNaN(date.getTime()) ? '' : localMinute(date);
}

export function serializeCycleDeadline(value: string): string {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && localMinute(date) === value ? date.toISOString() : '';
}

export function formatCycleDeadline(deadline: string): string {
  return cycleDeadlineInputValue(deadline).replace('T', ' · ') || deadline;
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
