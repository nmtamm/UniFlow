import type {
  ReviewCycle,
  ReviewEvidenceTask,
  RevieweeProgress,
  RevieweeTrackingBadge,
  Task,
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
    if (new Date(deadline).getTime() < Date.parse(`${minDate}T00:00:00+07:00`)) {
      return `Submission deadline must be at least ${minDate} 00:00 (after End Date).`;
    }
  }
  const nowMinute = localMinute(now);
  if (deadline <= nowMinute) {
    return `Submission deadline must be later than current time (${nowMinute.replace('T', ' ')}).`;
  }
  return null;
}

export function validateCreateCycle(input: { name: string; startDate: string; endDate: string; deadline: string; metrics: unknown[]; includedCount: number }): string | null {
  const name = input.name.trim();
  if (!name) return 'Please enter a cycle name.';
  if (name.length > 255) return 'Cycle name cannot exceed 255 characters.';
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!validDate(input.startDate)) return 'Please select a valid start date.';
  if (!validDate(input.endDate)) return 'Please select a valid end date.';
  if (input.startDate > input.endDate) return 'End date must be on or after start date.';
  if (!serializeCycleDeadline(input.deadline)) return 'Please select a valid submission deadline.';
  const deadlineError = validateCycleDeadline(input.deadline, input.endDate);
  if (deadlineError) return deadlineError;
  if (!input.metrics.length) return 'Select at least one performance metric.';
  if (!input.includedCount) return 'Include at least one reviewee.';
  return null;
}

export function validateExtendedDeadline(deadline: string, now = new Date()): string | null {
  if (!deadline) return 'Extended deadline is required.';
  const nowMinute = localMinute(now);
  if (deadline <= nowMinute) {
    return `Extended deadline must be later than current time (${nowMinute.replace('T', ' ')}).`;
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

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function ordinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return 'th';
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

function parseCycleDateToken(token: string): { year: number; month: number; day: number } | null {
  const trimmed = token.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) };
  }
  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    return { year: Number(dmyMatch[3]), month: Number(dmyMatch[2]), day: Number(dmyMatch[1]) };
  }
  return null;
}

function formatMonthDay(month: number, day: number): string {
  const monthName = SHORT_MONTHS[month - 1];
  if (!monthName) return '';
  return `${monthName} ${day}${ordinalSuffix(day)}`;
}

export function formatCycleTimeSpan(timeSpan: string): string {
  const parts = timeSpan.split(/\s*–\s*|\s+-\s+/);
  if (parts.length !== 2) return timeSpan;
  const start = parseCycleDateToken(parts[0]);
  const end = parseCycleDateToken(parts[1]);
  if (!start || !end) return timeSpan;
  const startLabel = formatMonthDay(start.month, start.day);
  const endLabel = formatMonthDay(end.month, end.day);
  if (!startLabel || !endLabel) return timeSpan;
  if (start.year === end.year) {
    return `${startLabel} – ${endLabel}, ${end.year}`;
  }
  return `${startLabel}, ${start.year} – ${endLabel}, ${end.year}`;
}

export function formatCycleDeadline(deadline: string): string {
  const local = cycleDeadlineInputValue(deadline);
  if (!local) return deadline;
  const [datePart, timePart] = local.split('T');
  const parsed = datePart ? parseCycleDateToken(datePart) : null;
  if (!parsed || !timePart) return local.replace('T', ' · ');
  const label = formatMonthDay(parsed.month, parsed.day);
  return label ? `${label}, ${parsed.year} · ${timePart}` : local.replace('T', ' · ');
}

export type CycleStageKey =
  | 'needs_action'
  | 'peer_in_progress'
  | 'ready_for_manager'
  | 'waiting_others'
  | 'manager_reviewing'
  | 'completed';

export interface CycleStageGroup {
  key: CycleStageKey;
  title: string;
  hint: string;
  tone: 'klein' | 'amber' | 'green' | 'ghost';
  cycles: ReviewCycle[];
}

const STAGE_META: Record<CycleStageKey, Omit<CycleStageGroup, 'key' | 'cycles'>> = {
  needs_action: {
    title: 'Needs your review',
    hint: 'You still have assigned reviews to submit in these cycles.',
    tone: 'klein',
  },
  peer_in_progress: {
    title: 'Peer review in progress',
    hint: 'Some reviewers have not submitted yet.',
    tone: 'amber',
  },
  ready_for_manager: {
    title: 'Ready for manager review',
    hint: 'Every self and peer review is in. You can move on to calibration.',
    tone: 'green',
  },
  waiting_others: {
    title: 'Submitted, waiting for others',
    hint: 'You finished all of your reviews. The cycle is still open for teammates.',
    tone: 'ghost',
  },
  manager_reviewing: {
    title: 'In manager review',
    hint: 'Reviews are locked while the manager calibrates and publishes ratings.',
    tone: 'amber',
  },
  completed: {
    title: 'Completed',
    hint: 'Final reports are published.',
    tone: 'green',
  },
};

const STAGE_ORDER_MEMBER: CycleStageKey[] = [
  'needs_action',
  'waiting_others',
  'manager_reviewing',
  'completed',
];
const STAGE_ORDER_MANAGER: CycleStageKey[] = [
  'peer_in_progress',
  'ready_for_manager',
  'manager_reviewing',
  'completed',
];

export function cycleStageFor(cycle: ReviewCycle, isManager: boolean): CycleStageKey {
  if (cycle.status === 'completed') return 'completed';
  if (cycle.status === 'manager_reviewing') return 'manager_reviewing';
  if (isManager) return cycle.hasPending ? 'peer_in_progress' : 'ready_for_manager';
  return cycle.memberSubmitted ? 'waiting_others' : 'needs_action';
}

/** Groups cycles by lifecycle stage for the role, keeping the stage order and hiding empty groups. */
export function groupCyclesByStage(cycles: ReviewCycle[], isManager: boolean): CycleStageGroup[] {
  const order = isManager ? STAGE_ORDER_MANAGER : STAGE_ORDER_MEMBER;
  return order
    .map((key) => ({
      key,
      ...STAGE_META[key],
      cycles: cycles.filter((cycle) => cycleStageFor(cycle, isManager) === key),
    }))
    .filter((group) => group.cycles.length > 0);
}

export function stageSummaries(
  cycles: ReviewCycle[],
  isManager: boolean,
): Array<Pick<CycleStageGroup, 'key' | 'title' | 'tone'> & { count: number }> {
  const order = isManager ? STAGE_ORDER_MANAGER : STAGE_ORDER_MEMBER;
  return order.map((key) => ({
    key,
    title: STAGE_META[key].title,
    tone: STAGE_META[key].tone,
    count: cycles.filter((cycle) => cycleStageFor(cycle, isManager) === key).length,
  }));
}

export type TaskSortMode = 'oldest' | 'newest' | 'on_time_first' | 'pending_first';

export const TASK_SORT_OPTIONS: Array<{ value: TaskSortMode; label: string }> = [
  { value: 'oldest', label: 'Oldest to newest' },
  { value: 'newest', label: 'Newest to oldest' },
  { value: 'on_time_first', label: 'On-time first' },
  { value: 'pending_first', label: 'Pending first' },
];

function taskSortTimestamp(task: ReviewEvidenceTask): number | null {
  const deadlineMs = Date.parse(task.deadline);
  if (Number.isFinite(deadlineMs)) return deadlineMs;
  const completedMs = Date.parse(task.completionTime);
  return Number.isFinite(completedMs) ? completedMs : null;
}

function compareTasksByDate(a: ReviewEvidenceTask, b: ReviewEvidenceTask, descending = false): number {
  const ta = taskSortTimestamp(a);
  const tb = taskSortTimestamp(b);
  if (ta !== null && tb !== null && ta !== tb) {
    return descending ? tb - ta : ta - tb;
  }
  if (ta !== null && tb === null) return -1;
  if (ta === null && tb !== null) return 1;
  return descending ? b.id - a.id : a.id - b.id;
}

const ON_TIME_FIRST_RANK: Record<ReviewEvidenceTask['status'], number> = {
  'On-Time': 0,
  Late: 1,
  Pending: 2,
};

const PENDING_FIRST_RANK: Record<ReviewEvidenceTask['status'], number> = {
  Pending: 0,
  Late: 1,
  'On-Time': 2,
};

export const MIN_REVIEW_NON_WHITESPACE_CHARS = 50;
export const LOW_TASK_COUNT_THRESHOLD = 2;

export function countNonWhitespaceChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/** Counts non-personal project tasks assigned to a member whose due date falls within [startDate, endDate]. */
export function countMemberTasksInPeriod(
  tasks: Array<Pick<Task, 'assigneeId' | 'dueDate' | 'isPersonal'>>,
  memberId: number | string,
  startDate: string,
  endDate: string,
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return 0;
  }
  if (startDate > endDate) return 0;
  const targetId = String(memberId);
  let count = 0;
  for (const task of tasks) {
    if (task.isPersonal || task.assigneeId === null) continue;
    if (String(task.assigneeId) !== targetId) continue;
    const dueDay = task.dueDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDay)) continue;
    if (dueDay >= startDate && dueDay <= endDate) {
      count += 1;
    }
  }
  return count;
}

/** Sorts task evidence chips by chronological order or completion status. */
export function sortMemberTasks(
  tasks: ReviewEvidenceTask[],
  mode: TaskSortMode,
): ReviewEvidenceTask[] {
  return [...tasks].sort((a, b) => {
    if (mode === 'newest') return compareTasksByDate(a, b, true);
    if (mode === 'on_time_first') {
      const rankDiff = ON_TIME_FIRST_RANK[a.status] - ON_TIME_FIRST_RANK[b.status];
      return rankDiff !== 0 ? rankDiff : compareTasksByDate(a, b, false);
    }
    if (mode === 'pending_first') {
      const rankDiff = PENDING_FIRST_RANK[a.status] - PENDING_FIRST_RANK[b.status];
      return rankDiff !== 0 ? rankDiff : compareTasksByDate(a, b, false);
    }
    return compareTasksByDate(a, b, false);
  });
}
