import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import { calendarTasks } from './logic';

export function useCalendarTasks() {
  const { role, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds, scope } = useProjectScope(user_id);
  const { data = [] } = useQuery({ queryKey: queryKeys.tasks, queryFn: () => api.tasks.listTasks(user_id, Number(scope)) });
  return useMemo(
    () => calendarTasks(data, { role, memberId: member.id, projectIds }),
    [data, role, member.id, projectIds],
  );
}
