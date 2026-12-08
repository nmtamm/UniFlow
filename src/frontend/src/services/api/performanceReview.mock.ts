import type {
  CreateCycleInput,
  CycleTrackingSnapshot,
  Member,
  ResolveDeadlineInput,
  UpsertReviewReportInput,
  UpdateTaskWeightInput,
  PublishFinalReviewInput,
  SendCycleReminderPayload,
  AiPerformanceReportInput,
} from '@/types';
import { useSessionStore } from '@/stores/sessionStore';
import { ApiError } from './client';
import { avatarColorFor, initialsFor } from '@/utils/account';

// Feature-only preview state. Reloading the page starts a new preview session.
const snapshots = new Map<string, CycleTrackingSnapshot>();
const currentUserId = () => String(useSessionStore.getState().session?.member.id ?? 7);
const key = (projectId: number, cycleId: string) => `${projectId}:${cycleId}`;

export function previewMembers(): Member[] {
  const current = useSessionStore.getState().session?.member;
  const members = ['Alex', 'Sam'].map((name, index) => ({
    id: -(index + 1),
    name,
    fullName: name,
    initials: initialsFor(name),
    avatarColor: avatarColorFor(name),
  }));
  return [
    current ?? {
      id: 7,
      name: 'Manager',
      fullName: 'Manager',
      initials: 'MA',
      avatarColor: avatarColorFor('Manager'),
    },
    ...members,
  ];
}

function load(projectId: number, cycleId: string) {
  const snapshot = snapshots.get(key(projectId, cycleId));
  if (!snapshot) throw new ApiError('Review cycle not found.', 404);
  return snapshot;
}

function refresh(snapshot: CycleTrackingSnapshot) {
  snapshot.cycle.hasPending = snapshot.pendingReviewers.some((item) => !item.skipped);
  snapshot.memberAssignments = snapshot.reviewees.flatMap((reviewee) => {
    if (reviewee.excluded) return [];
    const isSelf = reviewee.id === currentUserId();
    const peer = reviewee.peerReports.find((report) => report.reviewerId === currentUserId());
    if (!isSelf && !peer) return [];
    const pending = snapshot.pendingReviewers.find(
      (item) => item.revieweeId === reviewee.id && item.reviewerId === currentUserId(),
    );
    return [
      {
        id: reviewee.id,
        name: reviewee.name,
        isSelf,
        submitted: isSelf ? reviewee.hasSubmittedSelf : Boolean(peer?.submitted),
        skipped: Boolean(pending?.skipped),
        stats: reviewee.stats,
        tasks: reviewee.tasks,
        draftMarkdown: isSelf ? reviewee.selfReportMarkdown : (peer?.markdown ?? ''),
      },
    ];
  });
  snapshot.cycle.memberSubmitted = snapshot.memberAssignments.every(
    (item) => item.submitted || item.skipped,
  );
}

export const performanceReviewPreview = {
  async listPerformanceCycles(projectId: number) {
    return structuredClone(
      [...snapshots.values()]
        .filter((item) => item.cycle.projectId === projectId)
        .map((item) => item.cycle),
    );
  },
  async createPerformanceCycle(projectId: number, input: CreateCycleInput) {
    const id = crypto.randomUUID();
    const members = previewMembers();
    const nameFor = (id: string) =>
      members.find((member) => String(member.id) === id)?.fullName ?? id;
    const snapshot: CycleTrackingSnapshot = {
      cycle: {
        id,
        projectId,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
        timeSpan: `${input.startDate} – ${input.endDate}`,
        deadline: new Date(input.deadline).toISOString(),
        status: 'peer_reviewing',
        targetCount: input.assignments.filter((item) => !item.excluded).length,
        memberSubmitted: false,
        hasPending: false,
      },
      reviewees: input.assignments.map((item) => ({
        id: item.revieweeId,
        name: nameFor(item.revieweeId),
        role: item.revieweeId === currentUserId() ? 'manager' : 'member',
        excluded: item.excluded,
        status: 'no_tasks',
        tasksCount: 0,
        hasSubmittedSelf: false,
        peers: item.peerIds,
        peersSubmittedCount: 0,
        defaultPoints: 0,
        selfCalibratedPoints: null,
        isCalibrated: false,
        stats: { completion: '0%', onTime: '0%' },
        tasks: [],
        selfReportMarkdown: '',
        peerReports: item.peerIds.map((id) => ({
          reviewerId: id,
          reviewerName: nameFor(id),
          submitted: false,
          submittedAt: null,
          markdown: '',
        })),
        managerReportMarkdown: '',
        finalRating: null,
      })),
      pendingReviewers: [],
      memberAssignments: [],
    };
    for (const reviewee of snapshot.reviewees.filter((item) => !item.excluded)) {
      const reviewers =
        reviewee.role === 'manager' ? reviewee.peers : [reviewee.id, ...reviewee.peers];
      snapshot.pendingReviewers.push(
        ...reviewers.map((id) => ({
          id: id === reviewee.id ? `self-${id}` : `peer-${reviewee.id}-${id}`,
          revieweeId: reviewee.id,
          revieweeName: reviewee.name,
          reviewerId: id,
          reviewerName: nameFor(id),
          type: id === reviewee.id ? ('Self-Review' as const) : ('Peer Review' as const),
          skipped: false,
        })),
      );
    }
    refresh(snapshot);
    snapshots.set(key(projectId, id), snapshot);
    return structuredClone(snapshot.cycle);
  },
  async getPerformanceCycleTracking(projectId: number, cycleId: string) {
    const snapshot = load(projectId, cycleId);
    refresh(snapshot);
    return structuredClone(snapshot);
  },
  async resolvePerformanceCycleDeadline(
    projectId: number,
    cycleId: string,
    input: ResolveDeadlineInput,
  ) {
    const snapshot = load(projectId, cycleId);
    snapshot.cycle.deadline = new Date(input.extendedDeadline).toISOString();
    snapshot.cycle.status = 'deadline_extended';
    snapshot.pendingReviewers.forEach((item) => {
      if (input.skippedReviewerIds.includes(item.id)) item.skipped = true;
    });
    refresh(snapshot);
    return structuredClone(snapshot.cycle);
  },
  async skipPendingPerformanceReviewers(projectId: number, cycleId: string, ids: string[]) {
    const snapshot = load(projectId, cycleId);
    snapshot.pendingReviewers.forEach((item) => {
      if (ids.includes(item.id)) item.skipped = true;
    });
    snapshot.cycle.status = 'manager_reviewing';
    refresh(snapshot);
    return structuredClone(snapshot.cycle);
  },
  async sendPerformanceReviewReminder(input: SendCycleReminderPayload) {
    const snapshot = load(input.projectId, input.cycleId);
    const recipients = new Set(
      input.targets
        .filter(
          (target) =>
            target.reviewerId !== currentUserId() &&
            snapshot.pendingReviewers.some(
              (item) =>
                !item.skipped &&
                item.revieweeId === target.revieweeId &&
                item.reviewerId === target.reviewerId,
            ),
        )
        .map((item) => item.reviewerId),
    );
    return { sentCount: recipients.size, cycleId: input.cycleId };
  },
  async updateReviewTaskWeight(
    projectId: number,
    cycleId: string,
    userId: string,
    input: UpdateTaskWeightInput,
  ) {
    const reviewee = load(projectId, cycleId).reviewees.find((item) => item.id === userId);
    const task = reviewee?.tasks.find((item) => item.id === input.taskId);
    if (!task || !reviewee) throw new ApiError('Task not found.', 404);
    if (input.role === 'manager') task.managerWeight = input.weight;
    else task.selfWeight = input.weight;
    return {
      calibratedPoints: reviewee.tasks.reduce(
        (total, task) => total + { light: 1, normal: 2, heavy: 3 }[task.managerWeight],
        0,
      ),
    };
  },
  async upsertPerformanceReviewReport(
    projectId: number,
    cycleId: string,
    input: UpsertReviewReportInput,
  ) {
    const snapshot = load(projectId, cycleId);
    const reviewee = snapshot.reviewees.find((item) => item.id === input.targetUserId);
    const pending = snapshot.pendingReviewers.find(
      (item) => item.revieweeId === input.targetUserId && item.reviewerId === currentUserId(),
    );
    if (!reviewee || !pending || pending.skipped) throw new ApiError('Review is unavailable.', 409);
    const updatedAt = new Date().toISOString();
    if (input.kind === 'self') {
      reviewee.selfReportMarkdown = input.markdown;
      reviewee.hasSubmittedSelf = input.submit;
    } else {
      const peer = reviewee.peerReports.find((item) => item.reviewerId === currentUserId());
      if (!peer) throw new ApiError('Review assignment not found.', 404);
      Object.assign(peer, {
        markdown: input.markdown,
        submitted: input.submit,
        submittedAt: input.submit ? updatedAt : null,
      });
      reviewee.peersSubmittedCount = reviewee.peerReports.filter((item) => item.submitted).length;
    }
    if (input.submit)
      snapshot.pendingReviewers = snapshot.pendingReviewers.filter((item) => item !== pending);
    refresh(snapshot);
    return { submitted: input.submit, updatedAt };
  },
  async publishFinalPerformanceReview(
    projectId: number,
    cycleId: string,
    userId: string,
    input: PublishFinalReviewInput,
  ) {
    const snapshot = load(projectId, cycleId);
    const reviewee = snapshot.reviewees.find((item) => item.id === userId);
    if (!reviewee) throw new ApiError('Reviewee not found.', 404);
    Object.assign(reviewee, {
      isCalibrated: true,
      finalRating: input.rating,
      managerReportMarkdown: input.markdown,
    });
    if (snapshot.reviewees.filter((item) => !item.excluded).every((item) => item.isCalibrated))
      snapshot.cycle.status = 'completed';
    return { published: true, rating: input.rating };
  },
  async generateAiPerformanceReport(
    _projectId: number,
    _cycleId: string,
    input: AiPerformanceReportInput,
  ) {
    return {
      markdown:
        input.draftText ||
        '# Preview performance review\n\nDescribe achievements and areas to develop.',
    };
  },
  async exportFinalPerformanceReport(
    projectId: number,
    cycleId: string,
    userId: string,
    format: string,
  ) {
    if (format !== 'markdown')
      throw new ApiError(
        'Preview supports Markdown export. Enable the API to test PDF and DOCX.',
        501,
      );
    const reviewee = load(projectId, cycleId).reviewees.find((item) => item.id === userId);
    if (!reviewee) throw new ApiError('Reviewee not found.', 404);
    return new Blob([reviewee.managerReportMarkdown], { type: 'text/markdown' });
  },
};

export function resetPerformanceReviewPreview() {
  snapshots.clear();
}
