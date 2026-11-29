import type { ProjectId, Role, Task } from '@/types';
import { dayKey } from '@/utils/date';
import { isRelatedToMember } from '@/utils/task';

export interface CalendarViewer {
  memberId: number;
  /** The viewer's role in each project the current scope covers. */
  roles: ReadonlyMap<ProjectId, Role>;
}

/**
 * Tasks the calendar may plot: everything with a due date in the projects on screen. A manager sees
 * their whole project; a member sees only work that concerns them; nobody sees another person's
 * personal task.
 */
export function calendarTasks(tasks: Task[], viewer: CalendarViewer): Task[] {
  return tasks.filter((task) => {
    const role = viewer.roles.get(task.projectId);
    if (!role || !dayKey(task.dueDate)) return false;
    if (task.isPersonal) return task.assigneeId === viewer.memberId;
    return role === 'manager' || isRelatedToMember(task, tasks, viewer.memberId);
  });
}

/** Tasks grouped by the calendar day they are due, keyed 'YYYY-MM-DD'. */
export function tasksByDay(tasks: Task[]): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = dayKey(task.dueDate);
    map.set(key, [...(map.get(key) ?? []), task]);
  }
  return map;
}

/**
 * The due date closest to `from` among `tasks`, preferring upcoming ones. Lets an empty month point
 * at the month that actually holds work instead of saying nothing.
 */
export function nearestDueDate(tasks: Task[], from: string): string | undefined {
  const days = [...new Set(tasks.map((task) => dayKey(task.dueDate)).filter(Boolean))];
  if (days.length === 0) return undefined;
  const upcoming = days.filter((day) => day >= from).sort();
  if (upcoming.length > 0) return upcoming[0];
  return days.sort().at(-1);
}
