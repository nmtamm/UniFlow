import { useQueries } from '@tanstack/react-query';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { api, queryKeys } from '@/services/api';
import type { ProjectId, Role, Task } from '@/types';
import { calendarTasks } from './logic';

/** "manager" however the backend spells it: a bare string or { role }. */
function roleOf(data: unknown): Role {
  const value = typeof data === 'string' ? data : ((data as { role?: string })?.role ?? '');
  return value.toLowerCase() === 'manager' ? 'manager' : 'member';
}

/**
 * Every task the calendar may plot, across the projects the current scope covers. One request per
 * project, under the same query keys the task board uses, so a move on the board refreshes the
 * calendar too.
 */
export function useCalendarTasks(): { tasks: Task[]; isLoading: boolean } {
  const { session } = useSession();
  if (!session) throw new Error('The calendar requires a signed-in session.');
  const memberId = session.member.id;
  const { projectIds } = useProjectScope(memberId);

  const roleQueries = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: [...queryKeys.projectRoles, memberId, projectId],
      queryFn: () => api.projects.getProjectRole(memberId, projectId),
    })),
  });
  const taskQueries = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: queryKeys.projectTasks(memberId, projectId),
      queryFn: () => api.tasks.listTasks(memberId, projectId),
    })),
  });

  const roles = new Map<ProjectId, Role>(
    projectIds.map((projectId, index) => [projectId, roleOf(roleQueries[index]?.data)]),
  );
  const tasks = projectIds.flatMap((projectId, index) =>
    (taskQueries[index]?.data ?? []).filter((task) => task.projectId === projectId),
  );

  return {
    tasks: calendarTasks(tasks, { memberId, roles }),
    isLoading: [...roleQueries, ...taskQueries].some((query) => query.isLoading),
  };
}
