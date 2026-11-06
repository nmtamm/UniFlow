// Shared domain types. Dates are ISO strings: 'YYYY-MM-DD' for due dates.

export type Role = 'manager' | 'member';

export type Platform = 'Discord' | 'Telegram';

export type ProjectId = string;

/** The active workspace view: one project, or every project at once. */
export type ProjectScope = ProjectId | 'ALL';

export type Tone = 'klein' | 'purple' | 'green' | 'amber' | 'red' | 'ink' | 'ghost';

export interface Project {
  id: ProjectId;
  name: string;
  /** Short label used in the unified calendar, e.g. "CS300". */
  shortName: string;
  platform: Platform;
  channel: string;
  description: string;
  /** Task purposes defined for the project (UC 2.3); used for board grouping. */
  purposes: string[];
  tone: Tone;
}

export interface Member {
  id: string;
  name: string;
  fullName: string;
  email: string;
  handle: string;
  initials: string;
  /** Avatar background; part of the member's profile data. */
  avatarColor: string;
  /** Short focus label, e.g. "HCI" or "QA". */
  focus: string;
  skills: string[];
  /** Purposes this member is the best fit for; used by AI auto-assign. */
  strongPurposes: string[];
  velocity: number;
  skillFit: number;
  defaultRole: Role;
}

export interface Session {
  member: Member;
  role: Role;
}

export type TaskStatus = 'pending' | 'todo' | 'in_progress' | 'in_review' | 'done';

export interface Task {
  id: string;
  projectId: ProjectId;
  title: string;
  description: string;
  assigneeId: string;
  status: TaskStatus;
  dueDate: string;
  purpose: string;
  sprint: string | null;
  /** Personal tasks are private to their owner and excluded from project metrics. */
  isPersonal: boolean;
  /** Set on a rework task: the task that was sent back. */
  parentId: string | null;
  /** Set on a task that was sent back: its rework task. */
  childId: string | null;
  /** Initial embedded documents or shared resource links (UC 2.7 / Scenario 7) */
  resources?: string[];
}

export interface NewTaskInput {
  projectId: ProjectId;
  title: string;
  description: string;
  /** A member id, or 'AUTO' to let the AI pick by purpose. */
  assigneeId: string | 'AUTO';
  purpose: string;
  dueDate: string;
  isPersonal: boolean;
  sprint?: string | null;
  parentId?: string | null;
  resources?: string[];
  actorId?: string;
}

export interface AssigneeCandidate {
  memberId: string;
  fit: number;
}

/** A task proposed by the extractor, waiting for the manager's review. */
export interface ExtractedTask {
  id: string;
  projectId: ProjectId;
  title: string;
  description: string;
  /** Null means unassigned; the review screen highlights it. */
  assigneeId: string | null;
  recommendedAssigneeId: string;
  fitScore: number;
  /** Null means the chat stated no deadline; the review screen highlights it. */
  dueDate: string | null;
  rationale: string;
  candidates: AssigneeCandidate[];
  confirmed: boolean;
  memberReady: boolean;
}

export type SummaryModel = 'Gemini 1.5 Flash' | 'Qwen2.5-7B';
export type SummaryScope = 'buffer' | '24h' | 'custom';
export type SummaryDepth = 'concise' | 'detailed' | 'tasks_only';

export interface SummaryRequest {
  scope: SummaryScope;
  model: SummaryModel;
  depth: SummaryDepth;
}

export interface ConversationSummary {
  model: SummaryModel;
  tokensUsed: number;
  /** Text with **bold** markers. */
  text: string;
  bufferedMessages: number;
  channel: string;
  /** Checkpoint timestamp from SQL Server PROJECT table (Scenario 5). */
  latestSummarizationTime?: string;
  /** Key decisions extracted from delta messages (Scenario 5). */
  keyDecisions?: string[];
  /** Unresolved discussions or items under monitoring (Scenario 5). */
  unresolvedIssues?: string[];
  /** Flag indicating whether the summary was newly generated or served from cache. */
  isNew?: boolean;
}

/** Per-project limits on how often the manager-triggered AI summary may run. */
export interface SummarySettings {
  /** Minutes that must pass after a summary before the next one can run. */
  cooldownMinutes: number;
  /** New messages needed since the last summary before the next one can run. */
  minNewMessages: number;
}

export type FeedbackStatus = 'confirmed' | 'adjustment_requested' | 'adjustment_accepted';

export interface DivisionFeedback {
  id: string;
  memberId: string;
  status: FeedbackStatus;
  note: string;
}

export type NotificationType = 'info' | 'success' | 'warn';

export type NotificationAction =
  | { kind: 'check-in'; label: string }
  | { kind: 'confirm-roles'; label: string; projectId: ProjectId }
  | { kind: 'navigate'; label: string; to: string };

export interface AppNotification {
  id: string;
  type: NotificationType;
  unread: boolean;
  title: string;
  body: string;
  time: string;
  action: NotificationAction;
}

export type FeedbackReason = 'deadline' | 'scope' | 'assignee' | 'other';
export type TaskFeedbackStatus = 'open' | 'resent' | 'rejected';

/** A member's feedback on a task assigned to them, reviewed by the project's managers. */
export interface TaskFeedback {
  id: string;
  taskId: string;
  projectId: ProjectId;
  fromId: string;
  reason: FeedbackReason;
  message: string;
  /** Only for deadline feedback; null when the member suggested no date. */
  proposedDueDate: string | null;
  status: TaskFeedbackStatus;
  /** Local date and time, 'YYYY-MM-DDTHH:MM'. */
  createdAt: string;
  /** The manager's note when resending or rejecting. */
  reply: string | null;
}

export type TaskInboxEvent = 'assigned' | 'resent' | 'feedback_rejected';

interface InboxItemBase {
  id: string;
  recipientId: string;
  projectId: ProjectId;
  taskId: string;
  /** Local date and time, 'YYYY-MM-DDTHH:MM'. */
  createdAt: string;
  unread: boolean;
}

/**
 * One card on the Notifications screen. Task cards are sent when a manager confirms an extracted
 * task (and when feedback on it is answered); feedback cards go only to the project's managers.
 */
export type InboxItem =
  | (InboxItemBase & { kind: 'task'; event: TaskInboxEvent; actorId: string; note: string | null })
  | (InboxItemBase & { kind: 'feedback'; feedbackId: string });

/** An inbox card as the API returns it, with the task's current title and deadline. */
export type InboxEntry = InboxItem & { taskTitle: string; dueDate: string | null };

/**
 * A task opened from a notification: either still in Task extraction (confirmed by the manager,
 * waiting for the assignee) or already on the task board.
 */
export interface ManagedTask {
  id: string;
  projectId: ProjectId;
  title: string;
  description: string;
  assigneeId: string | null;
  dueDate: string | null;
  source: 'extraction' | 'board' | 'pending';
  /** Board tasks only. */
  status: TaskStatus | null;
  /** Extracted tasks only: the assignee has accepted it. */
  memberReady: boolean;
  purpose: string | null;
  sprint: string | null;
  resources: string[];
  isRework: boolean;
}

export type CheckInResponse = 'working' | 'blocked' | 'snooze';

export interface PendingCheckIn {
  task: Task;
  memberId: string;
  assignedAgo: string;
  dueLabel: string;
}

export interface DetectedParticipant {
  member: Member;
  detectedNote: string;
  suggestedRole: Role;
}

export interface CrawlRequest {
  platform: Platform;
  name: string;
  channel: string;
  window: '7d' | '24h' | 'all';
}

export interface CrawlResult {
  messageCount: number;
  channel: string;
  participants: DetectedParticipant[];
}

export interface SprintOrderResult {
  mode: 'initial' | 'incremental' | 'nothing_to_assign';
  sprint: string | null;
  assignedCount: number;
}

export interface SprintState {
  initialized: boolean;
}

export type ReportModule = 'velocity' | 'rework' | 'workload' | 'risk' | 'digest' | 'salary';

export type ExportFormat = 'md' | 'csv' | 'tex';

export interface ReportSnapshot {
  id: string;
  title: string;
  meta: string;
  format: ExportFormat;
}

export interface SalaryProfile {
  memberId: string;
  role: string;
  tier: string;
  baseIncrease: number;
  competencies: string;
  justification: string;
}

export interface SocialAccount {
  id: string;
  name?: string;
  roles?: string[];
}

export interface Server {
  id: string;
  name?: string;
}

export interface ProjectMember {
  user_name: string;
  messaging_account_id: string;
  role: string;
}