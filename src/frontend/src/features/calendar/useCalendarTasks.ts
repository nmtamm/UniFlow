import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import { calendarTasks } from './logic';

export function useCalendarTasks() {
  const { role, member } = useRole();
  const { projectIds } = useProjectScope();
  const { data = [] } = useQuery({ queryKey: queryKeys.tasks, queryFn: api.tasks.listTasks });
  return useMemo(
    () => calendarTasks(data, { role, memberId: member.id, projectIds }),
    [data, role, member.id, projectIds],
  );
}
