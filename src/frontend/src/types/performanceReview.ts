export type TaskWeight = 'light' | 'normal' | 'heavy';

export type ReviewCycleStatus =
  | 'peer_reviewing'
  | 'manager_reviewing'
  | 'completed';

export type ReviewCyclePreset = 'custom' | 'q1' | 'q2' | 'q3' | 'q4' | 'h1' | 'h2' | 'year';

export type CycleMetricKey = 'completion_rate' | 'on_time_rate' | 'calibrated_points';

export type MemberWorkloadStatus = 'normal' | 'low_tasks' | 'no_tasks';

export type RevieweeTrackingBadge = 'Published' | 'Ready' | 'Overdue' | 'In Progress';

export type ReviewEditorMode = 'write' | 'split' | 'preview';

export interface ReviewCycle {
  id: string;
  projectId: number;
  name: string;
  timeSpan: string;
  startDate: string;
  endDate: string;
  deadline: string;
  status: ReviewCycleStatus;
  targetCount: number;
  memberSubmitted: boolean;
  hasPending: boolean;
}

export interface ReviewEvidenceTask {
  id: number;
  title: string;
  status: 'On-Time' | 'Late' | 'Pending';
  selfWeight: TaskWeight;
  managerWeight: TaskWeight;
  selfWeightReviewed?: boolean;
  managerWeightReviewed?: boolean;
  deadline: string;
  completionTime: string;
  managerReview: string;
}

export interface RevieweeStats {
  completion: string;
  onTime: string;
}

export interface PeerEvaluationReport {
  reviewerId: string;
  reviewerName: string;
  submitted: boolean;
  submittedAt: string | null;
  markdown: string;
}

export interface RevieweeProgress {
  id: string;
  name: string;
  role?: 'manager' | 'member';
  excluded: boolean;
  status: MemberWorkloadStatus;
  tasksCount: number;
  hasSubmittedSelf: boolean;
  peers: string[];
  peersSubmittedCount: number;
  defaultPoints: number;
  selfCalibratedPoints: number | null;
  isCalibrated: boolean;
  stats: RevieweeStats;
  tasks: ReviewEvidenceTask[];
  selfReportMarkdown: string;
  peerReports: PeerEvaluationReport[];
  managerReportMarkdown: string;
  finalRating: number | null;
}

export interface PendingReviewerItem {
  id: string;
  revieweeId: string;
  revieweeName: string;
  reviewerId: string;
  reviewerName: string;
  type: 'Self-Review' | 'Peer Review';
  skipped: boolean;
}

export interface CycleTrackingSnapshot {
  cycle: ReviewCycle;
  reviewees: RevieweeProgress[];
  pendingReviewers: PendingReviewerItem[];
  memberAssignments: Array<{
    id: string;
    name: string;
    isSelf: boolean;
    submitted: boolean;
    skipped?: boolean;
    stats: RevieweeStats;
    tasks: ReviewEvidenceTask[];
    draftMarkdown: string;
  }>;
}

export interface CreateCycleInput {
  name: string;
  preset?: ReviewCyclePreset;
  startDate: string;
  endDate: string;
  deadline: string;
  metrics: CycleMetricKey[];
  assignments: Array<{
    revieweeId: string;
    peerIds: string[];
    excluded: boolean;
  }>;
}

export interface ResolveDeadlineInput {
  extendedDeadline: string;
  skippedReviewerIds: string[];
}

export interface SendCycleReminderPayload {
  cycleId: string;
  projectId: number;
  scope: 'all_pending' | 'reviewee' | 'reviewer';
  targets: Array<{
    revieweeId: string;
    reviewerId: string;
    reviewType: 'self' | 'peer';
  }>;
}

export interface UpdateTaskWeightInput {
  taskId: number;
  role: 'self' | 'manager';
  weight: TaskWeight;
}

export interface UpsertReviewReportInput {
  targetUserId: string;
  kind: 'self' | 'peer';
  markdown: string;
  submit: boolean;
}

export interface PublishFinalReviewInput {
  rating: number;
  markdown: string;
}

export interface SaveManagerDraftInput {
  markdown: string;
  rating?: number;
}

export interface AiPerformanceReportInput {
  targetUserId: string;
  kind: 'self' | 'peer' | 'manager';
  mode: 'generate' | 'polish';
  draftText: string;
}

export type FinalReportExportFormat = 'pdf' | 'docx' | 'markdown';
