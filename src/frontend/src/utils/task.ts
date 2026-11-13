import type { Task, TaskStatus, Tone } from '@/types';

export const TASK_STATUSES: TaskStatus[] = ['pending', 'todo', 'in_progress', 'in_review', 'done'];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  pending: 'Pending',
  todo: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  done: 'Done',
};

export const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  pending: 'amber',
  todo: 'ghost',
  in_progress: 'klein',
  in_review: 'amber',
  done: 'green',
};

/**
 * A task concerns a member when it is assigned to them, or when it is the parent or the rework
 * child of one of their tasks.
 */
export function isRelatedToMember(task: Task, allTasks: Task[], memberId: string): boolean {
  if (task.assigneeId === memberId) return true;
  const byId = (id: string | null) => (id ? allTasks.find((t) => t.id === id) : undefined);
  return (
    byId(task.parentId)?.assigneeId === memberId || byId(task.childId)?.assigneeId === memberId
  );
}

export function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    pending: 0,
    todo: 0,
    in_progress: 0,
    in_review: 0,
    done: 0,
  };
  for (const task of tasks) counts[task.status] += 1;
  return counts;
}
