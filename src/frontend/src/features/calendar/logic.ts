import type { ProjectId, Role, Task } from '@/types';
import { isRelatedToMember } from '@/utils/task';

/**
 * Tasks shown on the dashboard calendar: on-going and to-do work in the selected projects.
 * Members only see tasks that concern them; nobody sees another person's personal tasks.
 */
export function calendarTasks(
  tasks: Task[],
  viewer: { role: Role; memberId: string; projectIds: ProjectId[] },
): Task[] {
  return tasks.filter(
    (t) =>
      viewer.projectIds.includes(t.projectId) &&
      (t.status === 'in_progress' || t.status === 'todo') &&
      (!t.isPersonal || t.assigneeId === viewer.memberId) &&
      (viewer.role === 'manager' || isRelatedToMember(t, tasks, viewer.memberId)),
  );
}
