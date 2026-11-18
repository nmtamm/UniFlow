// Shared domain types. Dates are ISO strings: 'YYYY-MM-DD' for due dates.
export * from './project';
export * from './purpose';
export * from './sprint';

export type Role = 'manager' | 'member';

export type Platform = 'Discord' | 'Telegram';

export type ProjectId = number;

/** The active workspace view: one project, or every project at once. */
export type ProjectScope = ProjectId | 'ALL';

export type Tone = 'klein' | 'purple' | 'green' | 'amber' | 'red' | 'ink' | 'ghost';

export interface Project {
  id: number;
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
  id: number;
  name: string;
  fullName: string;
  initials: string;
  avatarColor: string;
}

export interface Session {
  member: Member;
  role: Role;
}

export type TaskStatus = 'pending-accept' | 'to-do' | 'on-going' | 'in-review' | 'done';

export interface Task {
  id: number;
  title: string;
  projectId: number;
  description: string;
  assigneeId: number | null;
  status: TaskStatus;
  dueDate: string;
  purpose: string | null;
  sprint: string | null;
  /** Personal tasks are private to their owner and excluded from project metrics. */
  isPersonal: boolean;
  /** Set on a rework task: the task that was sent back. */
  parentId: number | null;
  /** Set on a task that was sent back: its rework task. */
  childId: number | null;
  /** Initial embedded documents or shared resource links (UC 2.7 / Scenario 7) */
  resources?: string[];
  sprint_id: number | null;
  purpose_id: number | null;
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
  id: number;
  title: string;
  projectId: number;
  description: string;
  assigneeId: number | null;
  dueDate: string | null;
  confirmed: boolean;
  memberReady: boolean;
  purpose_id: number | null;
  sprint_id: number | null;
  status: string | null;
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
  id: number;
  memberId: number;
  status: string;
  note: string; // relevant to member_feedback in backend
  reply?: string; // relevant to manager_feedback in backend
  taskId?: number; // relevant to task_id in backend
}

export type NotificationType = 'info' | 'success' | 'warn';

export interface AppNotification {
  id: number;
  type: NotificationType;
  unread: boolean;
  title: string; // relevant to task_title in backend
  body: string; // relevant to note in backend
  time: string; // relevant to created_at in backend
  user_id: number;
  project_id: ProjectId | null;
  task_id: number | null;
}

export type FeedbackReason = 'deadline' | 'scope' | 'assignee' | 'other';
export type TaskFeedbackStatus = 'open' | 'resent' | 'rejected';

/** A member's feedback on a task assigned to them, reviewed by the project's managers. */
export interface TaskFeedback {
  id: number;
  taskId: number;
  projectId: ProjectId;
  fromId: number;
  reason: FeedbackReason;
  message: string;
  /** Only for deadline feedback; null when the member suggested no date. */
  proposedDueDate: string | null;  // relevant to requested_due_date in backend
  status: TaskFeedbackStatus;
  /** The manager's note when resending or rejecting. */
  reply: string | null;
}

export type TaskInboxEvent = 'assigned' | 'resent' | 'feedback_rejected';

interface InboxItemBase {
  id: number;
  recipientId: number;
  projectId: ProjectId;
  taskId: number;
  /** Local date and time, 'YYYY-MM-DDTHH:MM'. */
  createdAt: string;
  unread: boolean;
}

/**
 * One card on the Notifications screen. Task cards are sent when a manager confirms an extracted
 * task (and when feedback on it is answered); feedback cards go only to the project's managers.
 */
export type InboxItem =
  | (InboxItemBase & { kind: 'task'; event: TaskInboxEvent; actorId: number; note: string | null })
  | (InboxItemBase & { kind: 'feedback'; feedbackId: number });

/** An inbox card as the API returns it, with the task's current title and deadline. */
export type InboxEntry = InboxItem & { taskTitle: string; dueDate: string | null };

/**
 * A task opened from a notification: either still in Task extraction (confirmed by the manager,
 * waiting for the assignee) or already on the task board.
 */
export interface ManagedTask {
  id: number;
  projectId: ProjectId;
  title: string;
  description: string;
  assigneeId: number | null; // relevant to user_id in backend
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
  purpose_id: number | null;
  sprint_id: number | null;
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

