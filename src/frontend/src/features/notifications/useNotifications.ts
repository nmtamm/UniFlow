import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import type { CheckInResponse } from '@/types';

export function useNotifications() {
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () => api.notifications.listNotifications(user_id),
  });
}

export function useUnreadCount(): number {
  const notifications = useNotifications();
  console.log('useUnreadCount notifications:', notifications.data);
  const items = Array.isArray(notifications.data) ? notifications.data : [];
  console.log('Unread notifications count:', items.filter((n) => Boolean(n.unread)).length);
  return items.filter((n) => Boolean(n.unread)).length;
}

export function useMarkAllRead(user_id: number, project_id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.notifications.markAllRead(user_id, project_id),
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
    mutationFn: ({ taskId, response }: { taskId: number; response: CheckInResponse }) =>
      api.notifications.respondToCheckIn(taskId, response),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
    },
  });
}
