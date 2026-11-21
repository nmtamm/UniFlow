import type { Task, TaskStatus, Tone } from '@/types';

export const TASK_STATUSES: TaskStatus[] = [
  'pending-accept',
  'to-do',
  'on-going',
  'in-review',
  'done',
];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  "pending-accept": 'Pending',
  "to-do": 'To do',
  "on-going": 'On going',
  "in-review": 'In review',
  done: 'Done',
};

export const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  "pending-accept": 'amber',
  "to-do": 'ghost',
  "on-going": 'klein',
  "in-review": 'amber',
  done: 'green',
};

/**
 * A task concerns a member when it is assigned to them, or when it is the parent or the rework
 * child of one of their tasks.
 */
export function isRelatedToMember(task: Task, allTasks: Task[], memberId: number): boolean {
  if (task.assigneeId === memberId) return true;
  const byId = (id: number | null) => (id ? allTasks.find((t) => t.id === id) : undefined);
  return (
    byId(task.parentId)?.assigneeId === memberId || byId(task.childId)?.assigneeId === memberId
  );
}

export function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    "pending-accept": 0,
    "to-do": 0,
    "on-going": 0,
    "in-review": 0,
    done: 0,
  };
  for (const task of tasks) counts[task.status] += 1;
  return counts;
}
