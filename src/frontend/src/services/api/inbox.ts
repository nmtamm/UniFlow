import axios from 'axios';
import { useSessionStore } from '@/stores/sessionStore';
import type { FeedbackReason, InboxEntry, ManagedTask, TaskFeedback } from '@/types';
import { ApiError, apiRoot, sessionConfig } from './client';
import { readNotifications } from './notifications';
import { getBoardTask } from './tasks';

export interface TaskDetail {
  task: ManagedTask;
  feedback: TaskFeedback[];
  feedbackUnavailable?: boolean;
}

export interface SendFeedbackInput {
  taskId: number;
  reason: FeedbackReason;
  message: string;
  proposedDueDate: string | null;
  /** The task's project. Supplied by the screen, which always knows it. */
  projectId?: number;
}

interface FeedbackResponse {
  id: number;
  task_id: number;
  project_id: number;
  requester_id: number;
  reason: FeedbackReason;
  member_feedback: string | null;
  manager_response: string | null;
  requested_due_date: string | null;
  status: TaskFeedback['status'];
}

export async function listInbox(userId: number): Promise<InboxEntry[]> {
  const notifications = await readNotifications(userId);
  return notifications.flatMap((item): InboxEntry[] => {
    const notification = {
      id: item.id,
      recipientId: item.user_id,
      projectId: item.project_id,
      createdAt: item.created_at,
      unread: item.unread,
      note: item.note,
    };
    if (item.event === 'project_invitation') {
      if (!item.invitation_status) return [];
      return [{
        ...notification,
        kind: 'project_invitation',
        taskId: null,
        invitationStatus: item.invitation_status,
      }];
    }
    if (item.event === 'performance_review_reminder') {
      return [{ ...notification, kind: 'performance_review', taskId: null }];
    }
    if (item.event === 'project_summary') return [];
    let title = item.task_title
    if (title === null && item.event === 'summary_created') {
      title = "New project summary arrived"
    }
    else if (title === null) {
      title = "Unknown task"
    }
    const base = {
      ...notification,
      taskId: item.task_id,
      createdAt: item.created_at,
      unread: item.unread,
      taskTitle: title,
      dueDate: item.due_date,
      actorId: item.actor_id,
    };
    if (
      item.kind === 'feedback' ||
      item.event === 'feedback' ||
      item.event === 'feedback_received'
    ) {
      // The card stands even without an id: the task's feedback panel still opens.
      return [
        {
          ...base,
          kind: 'feedback',
          feedbackId: item.feedback_id,
          reason: item.feedback_reason ?? null,
        },
      ];
    }
    return [
      {
        ...base,
        kind: 'task',
        event: item.event,
        feedbackId: item.feedback_id,
      },
    ];
  });
}

/** The signed-in person; every feedback route is addressed under their id. */
function signedInId(): number {
  const id = useSessionStore.getState().session?.member.id;
  if (!id) throw new ApiError('Sign in again to read or answer task feedback.');
  return id;
}

function toFeedback(item: FeedbackResponse): TaskFeedback {
  return {
    id: item.id,
    taskId: item.task_id,
    projectId: item.project_id,
    fromId: item.requester_id,
    reason: item.reason,
    message: item.member_feedback ?? '',
    proposedDueDate: item.requested_due_date,
    status: item.status,
    reply: item.manager_response,
  };
}

/** Every feedback the signed-in person can see. The server scopes it to their projects. */
async function listAllFeedback(): Promise<TaskFeedback[]> {
  const { data } = await axios.get<FeedbackResponse[]>(
    `${apiRoot}/${signedInId()}/feedbacks`,
    sessionConfig(),
  );
  return (Array.isArray(data) ? data : []).map(toFeedback);
}

export async function listTaskFeedback(taskId: number): Promise<TaskFeedback[]> {
  const all = await listAllFeedback();
  return all.filter((item) => item.taskId === taskId);
}

export async function getTaskDetail(
  taskId: number,
  scope?: Parameters<typeof getBoardTask>[1],
): Promise<TaskDetail> {
  const [task, feedback] = await Promise.all([
    getBoardTask(taskId, scope),
    listTaskFeedback(taskId).catch(() => null),
  ]);
  return {
    task: {
      ...task,
      dueDate: task.dueDate || null,
      source: task.status === 'pending-accept' ? 'pending' : 'board',
      memberReady: task.status !== 'pending-accept',
      resources: task.resources ?? [],
      isRework: task.parentId !== null,
    },
    feedback: feedback ?? [],
    feedbackUnavailable: feedback === null,
  };
}

/**
 * End of day for a date-picker value, without a zone.
 *
 * The feedback and task routes store these straight into SQL Server `DATETIME` columns:
 * `update_task` parses the string with `datetime.fromisoformat` and `create_assignment_feedback`
 * hands it to the driver as it is, so an offset would arrive as an aware datetime that the
 * column cannot hold. Every timestamp the server returns is zoneless too, so this matches it.
 */
export function deadlineAtEndOfDay(value: string | null): string | null {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:00` : value;
}

/** Preserve an existing ISO timestamp and attach the local offset to date-picker values. */
export function deadlineWithOffset(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || null;
  const date = new Date(`${value}T23:59:00`);
  const offset = -date.getTimezoneOffset();
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0');
  return `${value}T23:59:00${offset >= 0 ? '+' : '-'}${hours}:${minutes}`;
}

/** These routes answer `{ success, message }` rather than an HTTP error for a refused write. */
function confirm(data: { success?: boolean; message?: string } | undefined, fallback: string) {
  if (data && data.success === false) throw new ApiError(data.message || fallback);
}

export async function sendTaskFeedback(input: SendFeedbackInput): Promise<void> {
  const userId = signedInId();
  // Every feedback route is addressed under the task's project, so the screen must name it.
  const projectId = input.projectId;
  if (!projectId) throw new ApiError('Select the task’s project before sending feedback.');
  const { data } = await axios.post<{ success?: boolean; message?: string }>(
    `${apiRoot}/${userId}/projects/${projectId}/tasks/${input.taskId}/feedbacks`,
    {
      id: null,
      task_id: input.taskId,
      project_id: projectId,
      requester_id: userId,
      reason: input.reason,
      member_feedback: input.message.trim(),
      manager_response: null,
      requested_due_date:
        input.reason === 'deadline' ? deadlineAtEndOfDay(input.proposedDueDate) : null,
      status: 'open',
    },
    sessionConfig(),
  );
  confirm(data, 'The server did not accept your feedback.');
}

interface ResendChanges {
  title: string;
  description: string;
  assigneeId: number;
  purpose_id: number | null;
  sprint_id: number | null;
  dueDate: string | null;
}

const FEEDBACK_STATUS_OF: Record<'reply' | 'resend' | 'reject' | 'closed', TaskFeedback['status']> = {
  reply: 'open',
  resend: 'resent',
  reject: 'feedback_rejected',
  closed: 'closed',
};

/**
 * A manager answers a member's feedback.
 *
 * Replying only moves the feedback on. Resending saves the manager's changes to the task, and
 * rejecting keeps the task as it was written but releases it to the member, so both travel
 * through the task route in one call: the server stores the answer and the task together.
 */
export async function answerFeedback(input: {
  taskId: number;
  feedbackId: number;
  action: 'reply' | 'resend' | 'reject' | 'closed';
  note: string;
  changes?: ResendChanges;
}): Promise<void> {
  const userId = signedInId();
  const { changes } = input;
  const feedback = (await listAllFeedback()).find((item) => item.id === input.feedbackId);
  if (!feedback) throw new ApiError('This feedback no longer exists.');
  const projectId = feedback.projectId;
  const status = FEEDBACK_STATUS_OF[input.action];
  const note = input.note.trim() || null;

  // if (input.action === 'reply') {
  //   const { data } = await axios.post<{ success?: boolean; message?: string }>(
  //     `${apiRoot}/${userId}/projects/${projectId}/feedbacks/${input.feedbackId}/reply`,
  //     { manager_feedback: note ?? '', status },
  //     sessionConfig(),
  //   );
  //   confirm(data, 'The server did not record your answer.');
  //   return;
  // }

  const task = await getBoardTask(input.taskId, { userId, projectId });
  // Rejecting settles the question, so the task stops waiting and goes to the member's board.
  // Only ever forward: the status trigger rolls back anything that moves a task backwards.
  const nextStatus =
    input.action === 'reject' && task.status === 'pending-accept' ? 'to-do' : task.status;
  // Add UTC timezone info to dueDate
  console.log('Task due date before processing:', task.dueDate);
  const { data } = await axios.post<{ success?: boolean; message?: string }>(
    `${apiRoot}/${userId}/projects/${projectId}/tasks/${input.taskId}`,
    {
      task: {
        id: task.id,
        project_id: projectId,
        title: changes?.title.trim() || task.title,
        description: changes ? changes.description.trim() : task.description,
        due_date: changes ? (deadlineAtEndOfDay(changes.dueDate) ?? task.dueDate) : task.dueDate,
        personal: task.isPersonal,
        user_id: changes?.assigneeId ?? task.assigneeId,
        sprint_id: changes ? changes.sprint_id : task.sprint_id,
        purpose_id: changes ? changes.purpose_id : task.purpose_id,
        parent_task_id: task.parentId,
        resources: [],
        status: nextStatus,
        review: task.review,
      },
      feedback: {
        id: feedback.id,
        task_id: feedback.taskId,
        project_id: projectId,
        requester_id: feedback.fromId,
        reason: feedback.reason,
        member_feedback: feedback.message,
        manager_response: note,
        requested_due_date: feedback.proposedDueDate,
        status,
      },
    },
    sessionConfig(),
  );
  confirm(data, 'The server did not save your answer and the task.');
}
