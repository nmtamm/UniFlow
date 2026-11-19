import { db, nextId } from '@/services/mock';
import type {
  ExtractedTask,
  FeedbackReason,
  InboxEntry,
  ManagedTask,
  ProjectId,
  Task,
  TaskFeedback,
  TaskInboxEvent,
} from '@/types';
import { today } from '@/utils/date';
import { fail, respond } from './client';

export interface TaskDetail {
  task: ManagedTask;
  /** Every feedback on the task, newest first. The screen decides who may see which. */
  feedback: TaskFeedback[];
  /** Who assigned the task, from its latest task notification; null when unknown. */
  assignedById: string | null;
}

export interface SendFeedbackInput {
  taskId: string;
  fromId: string;
  reason: FeedbackReason;
  message: string;
  proposedDueDate: string | null;
}

/** Demo "now": the fixed demo date with the real clock time, 'YYYY-MM-DDTHH:MM'. */
function now(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${today()}T${hh}:${mm}`;
}

function managersOf(projectId: ProjectId): string[] {
  const roles = db.projectRoles[projectId] ?? {};
  return Object.keys(roles).filter((id) => roles[id] === 'manager');
}

type Found =
  | { source: 'extraction'; ext: ExtractedTask }
  | { source: 'pending'; task: Task }
  | { source: 'board'; task: Task };

/** An extracted task, a manual pending task, or the board task it was promoted to once both sides confirmed. */
function findTask(taskId: string): Found | null {
  const ext = db.extractedTasks.find((t) => String(t.id) === String(taskId));
  if (ext) return { source: 'extraction', ext };
  const pending = db.pendingTasks?.find((t) => t.id === taskId);
  if (pending) return { source: 'pending', task: pending };
  const boardId = db.promotedTasks[taskId] ?? taskId;
  const task = db.tasks.find((t) => t.id === boardId);
  if (task && task.status === 'pending') return { source: 'pending', task };
  return task ? { source: 'board', task } : null;
}

function toManaged(found: Found): ManagedTask {
  if (found.source === 'extraction') {
    const { ext } = found;
    return {
      id: String(ext.id),
      projectId: ext.projectId,
      title: ext.title || ext.description,
      description: ext.description,
      assigneeId: ext.assigneeId,
      dueDate: ext.dueDate,
      source: 'extraction',
      status: null,
      memberReady: ext.memberReady,
      purpose: null,
      sprint: null,
      resources: [],
      isRework: false,
    };
  }
  if (found.source === 'pending') {
    const { task } = found;
    return {
      id: task.id,
      projectId: task.projectId,
      title: task.title,
      description: task.description,
      assigneeId: task.assigneeId,
      dueDate: task.dueDate,
      source: 'pending',
      status: task.status ?? 'pending',
      memberReady: false,
      purpose: task.purpose,
      sprint: task.sprint,
      resources: task.resources ?? [],
      isRework: task.parentId !== null,
    };
  }
  const { task } = found;
  return {
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    assigneeId: task.assigneeId,
    dueDate: task.dueDate,
    source: 'board',
    status: task.status,
    memberReady: true,
    purpose: task.purpose,
    sprint: task.sprint,
    resources: task.resources ?? [],
    isRework: task.parentId !== null,
  };
}

function pushTaskItem(
  recipientId: string,
  task: { id: string | number; projectId: ProjectId },
  event: TaskInboxEvent,
  actorId: string,
  note: string | null,
): void {
  db.inbox.unshift({
    id: nextId('in-'),
    kind: 'task',
    recipientId,
    projectId: task.projectId,
    taskId: String(task.id),
    event,
    actorId,
    note,
    createdAt: now(),
    unread: true,
  });
}

/**
 * Called by Task extraction when the manager confirms a task: the assignee gets a task card.
 * This is the only place new task cards come from.
 */
export function notifyTaskConfirmed(ext: ExtractedTask): void {
  if (!ext.assigneeId) return;
  // A manager who takes the task themself already knows about it.
  if (managersOf(ext.projectId).includes(ext.assigneeId)) return;
  const actorId = managersOf(ext.projectId)[0] ?? ext.assigneeId;
  pushTaskItem(ext.assigneeId, ext, 'assigned', actorId, null);
}

/** Keeps cards pointing at a task when it moves from Task extraction to the board. */
export function notifyTaskPromoted(extId: string, boardId: string): void {
  db.promotedTasks[extId] = boardId;
}

/** The signed-in person's task and feedback cards, newest first, with each task's title. */
export function listInbox(memberId: string): Promise<InboxEntry[]> {
  const mine = db.inbox
    .filter((item) => item.recipientId === memberId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((item) => {
      const found = findTask(item.taskId);
      if (!found) return [];
      const task = toManaged(found);
      return [{ ...item, taskTitle: task.title, dueDate: task.dueDate }];
    });
  return respond(mine);
}

export function listTaskFeedback(): Promise<TaskFeedback[]> {
  return respond(db.taskFeedback);
}

export function markInboxRead(ids: string[]): Promise<void> {
  db.inbox.forEach((item) => {
    if (ids.includes(item.id)) item.unread = false;
  });
  return respond(undefined);
}

export function getTaskDetail(taskId: string): Promise<TaskDetail> {
  const found = findTask(taskId);
  if (!found) return fail('This task no longer exists.');
  const task = toManaged(found);
  const ids = [taskId, task.id];
  const feedback = db.taskFeedback
    .filter((f) => ids.includes(f.taskId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const assigned = db.inbox.find(
    (item) => item.kind === 'task' && ids.includes(item.taskId) && item.event === 'assigned',
  );
  return respond({
    task,
    feedback,
    assignedById: assigned && assigned.kind === 'task' ? assigned.actorId : null,
  });
}

/** The assignee reports a problem; every manager of the project gets a feedback card. */
export function sendTaskFeedback(input: SendFeedbackInput): Promise<TaskFeedback> {
  const found = findTask(input.taskId);
  if (!found) return fail('This task no longer exists.');
  const task = toManaged(found);
  if (task.assigneeId !== input.fromId) return fail('Only the assignee can send feedback.');
  if (managersOf(task.projectId).includes(input.fromId))
    return fail('Managers change their own tasks directly instead of sending feedback.');
  if (!input.message.trim()) return fail('Write what is wrong before sending.');

  const feedback: TaskFeedback = {
    id: nextId('tfb-'),
    taskId: task.id,
    projectId: task.projectId,
    fromId: input.fromId,
    reason: input.reason,
    message: input.message.trim(),
    proposedDueDate: input.reason === 'deadline' ? input.proposedDueDate : null,
    status: 'open',
    createdAt: now(),
    reply: null,
  };
  db.taskFeedback.unshift(feedback);
  for (const managerId of managersOf(task.projectId)) {
    db.inbox.unshift({
      id: nextId('in-'),
      kind: 'feedback',
      recipientId: managerId,
      projectId: task.projectId,
      taskId: task.id,
      feedbackId: feedback.id,
      createdAt: feedback.createdAt,
      unread: true,
    });
  }
  return respond(feedback);
}

function openFeedback(feedbackId: string, managerId: string) {
  const feedback = db.taskFeedback.find((f) => f.id === feedbackId);
  const found = feedback ? findTask(feedback.taskId) : null;
  if (!feedback || !found) return { error: 'This feedback no longer exists.' } as const;
  const task = toManaged(found);
  if (!managersOf(task.projectId).includes(managerId))
    return { error: 'Only a manager of this project can answer feedback.' } as const;
  if (feedback.status !== 'open') return { error: 'This feedback was already answered.' } as const;
  return { feedback, task, found } as const;
}

/** The manager updates the task (here, its deadline) and sends it back to the member. */
export function resendTask(
  feedbackId: string,
  managerId: string,
  changes: { dueDate: string; note: string },
): Promise<TaskFeedback> {
  const found = openFeedback(feedbackId, managerId);
  if ('error' in found) return fail(found.error ?? '');
  const { feedback, task } = found;
  if (found.found.source === 'extraction') found.found.ext.dueDate = changes.dueDate;
  else found.found.task.dueDate = changes.dueDate;
  feedback.status = 'resent';
  feedback.reply = changes.note.trim() || null;
  pushTaskItem(feedback.fromId, task, 'resent', managerId, feedback.reply);
  return respond(feedback);
}

/** The manager keeps the task as it is; the member is told why. */
export function rejectFeedback(
  feedbackId: string,
  managerId: string,
  note: string,
): Promise<TaskFeedback> {
  const found = openFeedback(feedbackId, managerId);
  if ('error' in found) return fail(found.error ?? '');
  const { feedback, task } = found;
  feedback.status = 'rejected';
  feedback.reply = note.trim() || null;
  pushTaskItem(feedback.fromId, task, 'feedback_rejected', managerId, feedback.reply);
  return respond(feedback);
}

/** The assignee accepts an assigned task; it moves to the board. */
export function acceptTask(taskId: string): Promise<Task | ExtractedTask> {
  const pendingIdx = db.pendingTasks?.findIndex((t) => t.id === taskId);
  if (pendingIdx !== undefined && pendingIdx !== -1) {
    const task = db.pendingTasks[pendingIdx];
    db.pendingTasks.splice(pendingIdx, 1);
    task.status = 'todo';
    const inTasks = db.tasks.find((t) => t.id === taskId);
    if (!inTasks) {
      db.tasks.unshift(task);
    } else {
      inTasks.status = 'todo';
    }
    return respond(task);
  }
  const inTasks = db.tasks.find((t) => t.id === taskId);
  if (inTasks) {
    inTasks.status = 'todo';
    return respond(inTasks);
  }
  const ext = db.extractedTasks.find((t) => String(t.id) === String(taskId));
  if (ext) {
    ext.memberReady = true;
    if (ext.confirmed) {
      const idx = db.extractedTasks.findIndex((t) => String(t.id) === String(taskId));
      if (idx !== -1) {
        const newTask: Task = {
          id: `TASK-${Date.now().toString().slice(-4)}`,
          projectId: ext.projectId,
          title: ext.title || ext.description,
          description: ext.description,
          assigneeId: ext.assigneeId ?? 'u_tam',
          status: 'todo',
          dueDate: ext.dueDate ?? '2026-10-25',
          purpose: 'Extracted task',
          sprint: 'Sprint 2',
          isPersonal: false,
          parentId: null,
          childId: null,
        };
        db.tasks.unshift(newTask);
        notifyTaskPromoted(String(ext.id), newTask.id);
        db.extractedTasks.splice(idx, 1);
      }
    }
    return respond(ext);
  }
  return fail('This task no longer exists.');
}
