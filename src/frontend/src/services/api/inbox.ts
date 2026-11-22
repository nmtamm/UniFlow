import axios from 'axios';
import type { FeedbackReason, InboxEntry, ManagedTask, TaskFeedback } from '@/types';
import { ApiError, apiRoot, sessionConfig } from './client';
import { markAllRead, readNotifications } from './notifications';
import { getBoardTask, taskBoardContractEnabled } from './tasks';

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
    if (item.task_id === null || item.event === 'project_summary') return [];
    const base = {
      id: item.id,
      recipientId: item.user_id,
      projectId: item.project_id,
      taskId: item.task_id,
      createdAt: item.created_at,
      unread: item.unread,
      taskTitle: item.task_title,
      dueDate: item.due_date,
      actorId: item.actor_id,
      note: item.note,
    };
    if (item.kind === 'feedback' || item.event === 'feedback_received') {
      if (item.feedback_id === null) return [];
      return [
        {
          ...base,
          kind: 'feedback',
          feedbackId: item.feedback_id,
          reason: item.feedback_reason ?? null,
        },
      ];
    }
    return [{ ...base, kind: 'task', event: item.event, feedbackId: item.feedback_id }];
  });
}

const feedbackUrl = (taskId: number) => `${apiRoot}/tasks/${taskId}/feedback`;

export async function listTaskFeedback(taskId: number): Promise<TaskFeedback[]> {
  if (!taskBoardContractEnabled()) throw new ApiError('Task feedback requires the Task Board API.');
  const { data } = await axios.get<FeedbackResponse[]>(feedbackUrl(taskId), sessionConfig());
  return data.map((item) => ({
    id: item.id,
    taskId: item.task_id,
    projectId: item.project_id,
    fromId: item.requester_id,
    reason: item.reason,
    message: item.member_feedback ?? '',
    proposedDueDate: item.requested_due_date,
    status: item.status,
    reply: item.manager_response,
  }));
}

export function markInboxRead(userId: number, projectId: number): Promise<void> {
  return markAllRead(userId, projectId);
}

export async function getTaskDetail(
  taskId: number,
  scope?: Parameters<typeof getBoardTask>[1],
): Promise<TaskDetail> {
  const [task, feedback] = await Promise.all([
    getBoardTask(taskId, scope),
    taskBoardContractEnabled() ? listTaskFeedback(taskId).catch(() => null) : null,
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

/** Preserve an existing ISO timestamp and attach the local offset to date-picker values. */
export function deadlineWithOffset(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || null;
  const date = new Date(`${value}T23:59:00`);
  const offset = -date.getTimezoneOffset();
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0');
  return `${value}T23:59:00${offset >= 0 ? '+' : '-'}${hours}:${minutes}`;
}

export async function sendTaskFeedback(input: SendFeedbackInput): Promise<void> {
  if (!taskBoardContractEnabled()) throw new ApiError('Task feedback requires the Task Board API.');
  await axios.post(
    feedbackUrl(input.taskId),
    {
      reason: input.reason,
      member_feedback: input.message.trim(),
      requested_due_date:
        input.reason === 'deadline' ? deadlineWithOffset(input.proposedDueDate) : null,
    },
    sessionConfig(),
  );
}

interface ResendChanges {
  title: string;
  description: string;
  assigneeId: number;
  purpose_id: number | null;
  sprint_id: number | null;
  dueDate: string | null;
}

export async function answerFeedback(input: {
  taskId: number;
  feedbackId: number;
  action: 'reply' | 'resend' | 'reject';
  note: string;
  changes?: ResendChanges;
}): Promise<void> {
  if (!taskBoardContractEnabled()) throw new ApiError('Task feedback requires the Task Board API.');
  const { changes } = input;
  await axios.patch(
    `${feedbackUrl(input.taskId)}/${input.feedbackId}`,
    {
      action: input.action,
      manager_response: input.note.trim() || null,
      ...(changes && {
        task: {
          title: changes.title,
          description: changes.description,
          user_id: changes.assigneeId,
          purpose_id: changes.purpose_id,
          sprint_id: changes.sprint_id,
          due_date: deadlineWithOffset(changes.dueDate),
        },
      }),
    },
    sessionConfig(),
  );
}
