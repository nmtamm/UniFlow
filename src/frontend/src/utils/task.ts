import type { Task, TaskStatus, Tone } from '@/types';

export const TASK_STATUSES: TaskStatus[] = [
  'pending-accept',
  'to-do',
  'on-going',
  'in-review',
  'rework_requested',
  'done',
];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  "pending-accept": 'Pending',
  "to-do": 'To do',
  "on-going": 'In progress',
  "in-review": 'In review',
  rework_requested: 'Rework',
  done: 'Done',
};

export const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  "pending-accept": 'amber',
  "to-do": 'ghost',
  "on-going": 'klein',
  "in-review": 'amber',
  rework_requested: 'red',
  done: 'green',
};

/**
 * A task concerns a member when it is assigned to them, or when it is the parent or the rework
 * child of one of their tasks.
 */
export function isRelatedToMember(task: Task, allTasks: Task[], memberId: number): boolean {
  if (task.assigneeId === memberId) return true;
  return allTasks.some((related) =>
    related.projectId === task.projectId && !related.isPersonal &&
    related.assigneeId === memberId &&
    (related.id === task.parentId || related.id === task.childId || related.parentId === task.id),
  );
}

export function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    "pending-accept": 0,
    "to-do": 0,
    "on-going": 0,
    "in-review": 0,
    rework_requested: 0,
    done: 0,
  };
  for (const task of tasks) counts[task.status] += 1;
  return counts;
}
