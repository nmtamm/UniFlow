import type { TaskStatus } from '@/types';

/** Direct payload received from backend for a task */
export interface TaskResponse {
  id: number;
  project_id: number;
  title: string;
  description: string | null;
  user_id: number | null;
  status: TaskStatus;
  due_date: string | null;
  personal: boolean | null;
  assigned_time: string | null;
  sprint_id: number | null;
  purpose_id: number | null;
  parent_task_id?: number | null;
  attachments?: string[];
  resources?: TaskResource[];
  review?: string | null;
}

export type CreatedTaskReceipt = Pick<
  TaskResponse,
  'id' | 'project_id' | 'user_id' | 'status' | 'personal'
>;

/** Unified payload for creating any task (official or personal) */
export interface CreateTaskInput {
  projectId: number;
  title: string;
  description?: string;
  assigneeId: number;
  dueDate: string;
  personal?: boolean;
  isRework?: boolean;
  parentId?: number | null;
  sprintId?: number | null;
  purposeId?: number | null;
  resources?: string[];
  files?: File[];
}

export interface SprintProposalDraft {
  removed_sprint_ids?: number[];
  sprints: Array<{
    sprint_key: string;
    is_proposed?: boolean;
    sprint_id: number | null;
    name: string;
    description?: string;
    start_date: string;
    end_date: string;
  }>;
  assignments: Array<{ task_id: number; sprint_key: string | null }>;
}

export interface SprintProposal extends SprintProposalDraft {
  proposal_id: string;
}

export interface PurposeProposalDraft {
  removed_purpose_ids?: number[];
  purposes: Array<{ purpose_key: string; is_proposed?: boolean; purpose_id: number | null; description: string }>;
  assignments: Array<{ task_id: number; purpose_key: string | null }>;
}

export interface PurposeProposal extends PurposeProposalDraft {
  proposal_id: string;
}

export type ProposalVersion = { proposal_id: string; revision: number };

export interface PendingProposal<T> {
  proposal: (T & ProposalVersion) | null;
  remaining_task_count: number;
}

export interface ProjectTaskScope {
  userId: number;
  projectId: number;
}

/**
 * The fields PATCH /api/tasks/{id} accepts for an existing task. The backend schema sets
 * extra="forbid", so resources and status must go through their own routes.
 */
export interface UpdateTaskMetadataInput {
  title?: string;
  description?: string | null;
  due_date?: string;
  sprint_id?: number | null;
  purpose_id?: number | null;
}

export interface TaskResource {
  id: number;
  task_id: number;
  link: string;
}
