import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import type { CheckInResponse } from '@/types';

export function useNotifications() {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: api.notifications.listNotifications,
  });
}

export function useUnreadCount(): number {
  const { data = [] } = useNotifications();
  return data.filter((n) => n.unread).length;
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.notifications.markAllRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
  });
}

/** The task waiting for the signed-in person's check-in (or the team's first one, for a manager). */
export function usePendingCheckIn() {
  const { role, member } = useRole();
  return useQuery({
    queryKey: [...queryKeys.checkIn, role, member.id],
    queryFn: () => api.notifications.getPendingCheckIn(role, member.id),
  });
}

export function useRespondToCheckIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, response }: { taskId: string; response: CheckInResponse }) =>
      api.notifications.respondToCheckIn(taskId, response),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
    },
  });
}
