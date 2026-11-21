import type { ProjectId, Role, Task } from '@/types';
import { TIME_GROUPS, timeGroupOf } from '@/utils/date';
import { isRelatedToMember } from '@/utils/task';
import { DEFAULT_FILTERS, type BoardFilters, type GroupBy } from '@/stores/taskBoardStore';

export { DEFAULT_FILTERS, type BoardFilters, type GroupBy };

export interface BoardViewer {
  role: Role;
  memberId: number;
  projectIds: ProjectId[];
}

/**
 * Tasks visible on the board. Managers see every task in the selected projects except other
 * people's personal tasks; members see only tasks that concern them.
 */
export function filterBoardTasks(
  tasks: Task[],
  viewer: BoardViewer,
  filters: BoardFilters,
): Task[] {
  return tasks.filter((task) => {
    if (!viewer.projectIds.includes(task.projectId)) return false;
    if (task.isPersonal && task.assigneeId !== viewer.memberId) return false;
    if (viewer.role === 'member') {
      if (!isRelatedToMember(task, tasks, viewer.memberId)) return false;
    } else if (filters.assigneeId !== 'ALL' && task.assigneeId !== filters.assigneeId) {
      return false;
    }
    if (filters.status !== 'ALL' && task.status !== filters.status) return false;
    if (filters.sprint === 'NONE' && task.sprint !== null) return false;
    if (filters.sprint !== 'ALL' && filters.sprint !== 'NONE' && task.sprint !== filters.sprint) {
      return false;
    }
    return true;
  });
}

export interface TaskGroup {
  name: string;
  tasks: Task[];
}

/** Swimlanes for the Time and Purpose views; every filtered task stays on screen. */
export function groupTasks(
  tasks: Task[],
  groupBy: GroupBy,
  purposes: string[],
  now?: string,
): TaskGroup[] {
  if (groupBy === 'none') {
    return [{ name: 'All tasks', tasks }];
  }

  if (groupBy === 'time') {
    return TIME_GROUPS.map((name) => ({
      name,
      tasks: tasks.filter((t) => timeGroupOf(t.dueDate, now) === name),
    }));
  }

  // Exclude null purposes
  const taskPurposes = tasks
    .map((t) => t.purpose)
    .filter((p): p is string => p !== null);

  const names = [...new Set([
    ...purposes,
    ...taskPurposes.filter((p) => !purposes.includes(p)),
  ])];

  return names.map((name) => ({
    name,
    tasks: tasks.filter((t) => t.purpose === name),
  }));
}

export function sprintNames(tasks: Task[]): string[] {
  const names = new Set(['Sprint 1', 'Sprint 2', 'Sprint 3']);
  tasks.forEach((t) => t.sprint && names.add(t.sprint));
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
