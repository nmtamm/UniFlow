import type { ProjectId } from './project';

export type TaskStatus =
    | 'pending-accept'
    | 'to-do'
    | 'on-going'
    | 'in-review'
    | 'rework-requested'
    | 'done';

export interface Task {
    id: number;
    title: string;
    projectId: number;
    description: string;
    assigneeId: number | null;
    assignedDate: string | null;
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
    /**
     * Embedded documents or shared resource links (UC 2.7 / Scenario 7). Set at creation and
     * changed afterwards from Task Detail; these are URLs only, so removing one needs the ids
     * from GET /api/tasks/{id}/resources.
     */
    resources?: string[];
    /** Manager review comment stored when approving a task from in-review to done. */
    review?: string | null;
    sprint_id: number | null;
    purpose_id: number | null;
}

export interface NewTaskInput {
    projectId: ProjectId;
    title: string;
    description: string;
    /** A member id, or 'AUTO' to let the AI pick by purpose. */
    assigneeId: number;
    purpose: string;
    dueDate: string;
    isPersonal: boolean;
    sprint?: string | null;
    parentId?: string | null;
    resources?: string[];
    actorId?: number;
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
    resources?: string[];
    parentRef?: number | null;
    confirmed: boolean;
    memberReady: boolean;
    purpose_id: number | null;
    sprint_id: number | null;
    status: string | null;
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

export type FeedbackReason = 'deadline' | 'scope' | 'assignee' | 'other';
export type TaskFeedbackStatus = 'open' | 'resent' | 'feedback_rejected' | 'closed';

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
    review?: string | null;
    isRework: boolean;
    isPersonal?: boolean;
    parentId?: number | null;
    purpose_id: number | null;
    sprint_id: number | null;
}

export interface ExtractionStatusResponse {
    project_id: ProjectId;
    status: 'idle' | 'processing' | 'failed' | 'completed';
    message: string | null;
}