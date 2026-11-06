import { db, nextId } from '@/services/mock';
import type { NewTaskInput, SprintOrderResult, SprintState, Task, TaskStatus } from '@/types';
import { diffDays, today } from '@/utils/date';
import { fail, respond } from './client';
import { pushNotification } from './notifications';

export function listTasks(): Promise<Task[]> {
  return respond(db.tasks);
}

export function getSprintState(): Promise<SprintState> {
  return respond({ initialized: db.sprint.initialized });
}

export interface StatusChangeResult {
  task: Task;
  /** Set when finishing a rework task also finished its parent. */
  finishedParent: Task | null;
}

/** Moves a task to a new column. Finishing a rework task finishes its parent too. */
export function updateTaskStatus(taskId: string, status: TaskStatus): Promise<StatusChangeResult> {
  const task = db.tasks.find((t) => t.id === taskId);
  if (!task) return fail('Task not found.');
  task.status = status;

  let finishedParent: Task | null = null;
  if (status === 'done' && task.parentId) {
    const parent = db.tasks.find((t) => t.id === task.parentId);
    if (parent) {
      parent.status = 'done';
      finishedParent = parent;
      pushNotification({
        type: 'success',
        title: `Parent task ${parent.id} auto-finished`,
        body: `Rework task ${task.id} was approved, so parent task ${parent.id} moved to Done.`,
        action: { kind: 'navigate', label: 'View board', to: '/tasks' },
      });
    }
  }
  return respond({ task, finishedParent });
}

/** Sends a task in review back: creates a linked rework task for the same assignee. */
export function requestRework(taskId: string): Promise<Task> {
  const parent = db.tasks.find((t) => t.id === taskId);
  if (!parent) return fail('Task not found.');
  const reworkCount = db.tasks.filter((t) => t.parentId === parent.id).length;
  const child: Task = {
    ...parent,
    id: `${parent.id}-R${reworkCount + 1}`,
    title: `[Rework] Revise & fix: ${parent.title}`,
    description: `Rework requested by Manager on parent task ${parent.id}. Complete and pass review on this task to auto-finish ${parent.id}.`,
    status: 'todo',
    isPersonal: false,
    parentId: parent.id,
    childId: null,
  };
  parent.childId = child.id;
  db.tasks.unshift(child);

  const assignee = db.members.find((m) => m.id === parent.assigneeId);
  pushNotification({
    type: 'warn',
    title: `Rework requested: ${child.id} created`,
    body: `Manager requested rework on ${parent.id}. New child task ${child.id} assigned to ${assignee?.name ?? 'the assignee'}.`,
    action: { kind: 'navigate', label: 'View on board', to: '/tasks' },
  });
  return respond(child);
}

function now(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${today()}T${hh}:${mm}`;
}

export interface CreateTaskResult {
  task: Task;
  autoAssigned: boolean;
  requiresConfirmation: boolean;
}

export function createTask(input: NewTaskInput): Promise<CreateTaskResult> {
  let assigneeId = input.assigneeId;
  const autoAssigned = assigneeId === 'AUTO';
  if (assigneeId === 'AUTO') {
    const projectMemberIds = db.projectMembers[input.projectId] ?? [];
    const best = db.members.find(
      (m) => projectMemberIds.includes(m.id) && m.strongPurposes.includes(input.purpose),
    );
    assigneeId = best?.id ?? db.members.find((m) => m.defaultRole === 'manager')!.id;
  }
  const task: Task = {
    id: nextId(input.isPersonal ? 'SELF-' : 'TASK-'),
    projectId: input.projectId,
    title: input.title,
    description: input.description,
    assigneeId,
    status: 'todo',
    dueDate: input.dueDate,
    purpose: input.purpose,
    sprint: input.sprint ?? null,
    isPersonal: input.isPersonal,
    parentId: input.parentId ?? null,
    childId: null,
    resources: input.resources ?? [],
  };

  const projectManagers = Object.keys(db.projectRoles[input.projectId] ?? {}).filter(
    (id) => db.projectRoles[input.projectId][id] === 'manager',
  );
  const creatorId =
    input.actorId ??
    projectManagers[0] ??
    db.members.find((m) => m.defaultRole === 'manager')?.id ??
    'u_tam';
  const isSelfAssignment = assigneeId === creatorId;
  const requiresConfirmation = !input.isPersonal && !isSelfAssignment;

  if (requiresConfirmation) {
    task.status = 'pending';
    db.tasks.unshift(task);
    if (!db.pendingTasks) db.pendingTasks = [];
    db.pendingTasks.unshift(task);

    // Dispatch inbox item for the assigned employee
    db.inbox.unshift({
      id: nextId('in-'),
      kind: 'task',
      recipientId: assigneeId,
      projectId: task.projectId,
      taskId: task.id,
      event: 'assigned',
      actorId: creatorId,
      note: null,
      createdAt: now(),
      unread: true,
    });

    const assignee = db.members.find((m) => m.id === assigneeId);
    pushNotification({
      type: 'info',
      title: `New task assigned: ${task.id}`,
      body: `Assigned "${task.title}" to ${assignee?.name ?? 'member'} by Project Manager (Due: ${task.dueDate}). Awaiting confirmation.`,
      action: { kind: 'navigate', label: 'Review on Board', to: `/tasks?taskId=${task.id}` },
    });
  } else {
    db.tasks.unshift(task);

    if (!input.isPersonal) {
      const assignee = db.members.find((m) => m.id === assigneeId);
      pushNotification({
        type: 'info',
        title: `New task assigned: ${task.id}`,
        body: `Assigned "${task.title}" to ${assignee?.name ?? 'member'} by Project Manager (Due: ${task.dueDate}).`,
        action: { kind: 'navigate', label: 'View on board', to: '/tasks' },
      });
    }
  }

  return respond({ task, autoAssigned, requiresConfirmation });
}

/**
 * The first run splits every project task into Sprint 1 and Sprint 2 by due date. Later runs only
 * place tasks that have no sprint yet, without reordering the existing sprints.
 */
export function autoOrderSprints(): Promise<SprintOrderResult> {
  const projectTasks = db.tasks.filter((t) => !t.isPersonal);
  if (!db.sprint.initialized) {
    const now = today();
    for (const task of projectTasks) {
      task.sprint = diffDays(now, task.dueDate) <= 1 ? 'Sprint 1' : 'Sprint 2';
    }
    db.sprint.initialized = true;
    return respond({ mode: 'initial', sprint: null, assignedCount: projectTasks.length });
  }
  const unsprinted = projectTasks.filter((t) => !t.sprint);
  if (unsprinted.length === 0) {
    return respond({ mode: 'nothing_to_assign', sprint: null, assignedCount: 0 });
  }
  const sprint = unsprinted.length >= 2 ? `Sprint ${db.sprint.nextNumber++}` : 'Sprint 2';
  for (const task of unsprinted) task.sprint = sprint;
  return respond({ mode: 'incremental', sprint, assignedCount: unsprinted.length });
}
