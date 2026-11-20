import type { ProjectId, Role, Task, TaskStatus } from '@/types';
import { TIME_GROUPS, timeGroupOf } from '@/utils/date';
import { isRelatedToMember } from '@/utils/task';
import { DEFAULT_FILTERS, type BoardFilters, type GroupBy } from '@/stores/taskBoardStore';

export { DEFAULT_FILTERS, type BoardFilters, type GroupBy };

export interface BoardViewer {
  memberId: number;
  roles: ReadonlyMap<ProjectId, Role>;
}

export function filterBoardTasks(
  tasks: Task[],
  viewer: BoardViewer,
  filters: BoardFilters,
): Task[] {
  return tasks.filter((task) => {
    const role = viewer.roles.get(task.projectId);
    if (!role || (task.isPersonal && task.assigneeId !== viewer.memberId)) return false;
    if (role === 'member' && !isRelatedToMember(task, tasks, viewer.memberId)) return false;
    if (filters.assigneeId !== 'ALL' && task.assigneeId !== filters.assigneeId) return false;
    if (filters.status !== 'ALL' && task.status !== filters.status) return false;
    if (filters.sprint === 'NONE') return task.sprint_id == null && !task.sprint;
    return filters.sprint === 'ALL' || String(task.sprint_id) === filters.sprint;
  });
}

export function openChildOf(task: Task, tasks: Task[]): Task | undefined {
  return tasks.find(
    (child) =>
      child.projectId === task.projectId &&
      (child.parentId === task.id || child.id === task.childId) &&
      child.status !== 'done',
  );
}

export function canRequestRework(task: Task, viewer: BoardViewer, tasks: Task[]): boolean {
  return (
    viewer.roles.get(task.projectId) === 'manager' &&
    !task.isPersonal &&
    task.status === 'in-review' &&
    !openChildOf(task, tasks)
  );
}

const nextStatus: Partial<Record<TaskStatus, TaskStatus>> = {
  'to-do': 'on-going',
  'on-going': 'in-review',
  'in-review': 'done',
};

export function canMoveTask(task: Task, target: TaskStatus, viewer: BoardViewer, tasks: Task[]) {
  const role = viewer.roles.get(task.projectId);
  const isOwner = task.assigneeId === viewer.memberId;
  if (!role || nextStatus[task.status] !== target) return false;
  if (task.isPersonal ? !isOwner : !isOwner && role !== 'manager') return false;
  return (
    target !== 'done' || ((task.isPersonal || role === 'manager') && !openChildOf(task, tasks))
  );
}

export interface TaskGroup {
  name: string;
  tasks: Task[];
}

export function groupTasks(
  tasks: Task[],
  groupBy: GroupBy,
  purposes: string[],
  now?: string,
): TaskGroup[] {
  if (groupBy === 'none') return [{ name: 'All tasks', tasks }];
  if (groupBy === 'time') {
    return TIME_GROUPS.map((name) => ({
      name,
      tasks: tasks.filter((task) => timeGroupOf(task.dueDate, now) === name),
    }));
  }
  const names = new Set([...purposes, ...tasks.map((task) => task.purpose || 'No purpose')]);
  return [...names].map((name) => ({
    name,
    tasks: tasks.filter((task) => (task.purpose || 'No purpose') === name),
  }));
}
