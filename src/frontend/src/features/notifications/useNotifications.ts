import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import type { PendingCheckIn } from '@/types';

/** How often the app asks the backend whether a new reminder is waiting. */
const CHECK_IN_POLL_MS = 1800_000;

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
  const items = Array.isArray(notifications.data) ? notifications.data : [];
  return items.filter((n) => Boolean(n.unread)).length;
}

export function useMarkAllRead(user_id: number, project_id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.notifications.markAllRead(user_id, project_id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
  });
}

/**
 * Fetches read-only reminders within the user's scope:
 * - member (`scope="self"`): `pending-accept`, `to-do` and `on-going`
 * - manager (`scope="team"`): `in-review` across managed projects
 */
export function usePendingCheckIns() {
  const { role, isManager, member } = useRole();
  const { scope, isAll } = useProjectScope(member.id);
  const projectId = isAll ? undefined : Number(scope);
  return useQuery({
    queryKey: [...queryKeys.checkIn, role, member.id, scope],
    queryFn: async () => {
      const mine = await api.reminders.listPendingCheckIns(member.id, {
        projectId,
        scope: 'self',
      });
      const toReview = isManager
        ? await api.reminders.listPendingCheckIns(member.id, {
          projectId,
          scope: 'team',
        })
        : [];
      return [...mine, ...toReview];
    },
    refetchInterval: CHECK_IN_POLL_MS,
    // refetchOnWindowFocus: true,
  });
}

/** The tasks waiting for the signed-in manager's review (`in-review`). */
export function useReviewCheckIns(): PendingCheckIn[] {
  const { data = [] } = usePendingCheckIns();
  return data.filter((item) => item.audience === 'manager');
}

/** The first reminder waiting, for places that only show one. */
export function usePendingCheckIn() {
  const query = usePendingCheckIns();
  return { ...query, data: query.data?.[0] ?? null };
}

/** The reminders aimed at the signed-in user as a member. */
export function useMyPendingCheckIns(): PendingCheckIn[] {
  const { member } = useRole();
  const { data = [] } = usePendingCheckIns();
  return data.filter((item) => item.audience === 'member' && item.memberId === member.id);
}

/** One project's reminder cadence. Only a manager of that project may read it. */
export function useReminderSettings(projectId: number | undefined) {
  const { isManager, member } = useRole();
  // return useQuery({
  //   queryKey: queryKeys.reminderSettings(projectId ?? 0),
  //   queryFn: () => api.reminders.getReminderSettings(member.id, projectId as number),
  //   enabled: isManager && projectId !== undefined,
  // });
  return null;
}

export function useUpdateReminderSettings(projectId: number | undefined) {
  const queryClient = useQueryClient();
  const { member } = useRole();
  // return useMutation({
  //   mutationFn: (intervalMinutes: number) =>
  //     api.reminders.updateReminderSettings(member.id, projectId as number, intervalMinutes),
  //   onSuccess: (settings) => {
  //     queryClient.setQueryData(queryKeys.reminderSettings(projectId ?? 0), settings);
  //     queryClient.invalidateQueries({ queryKey: queryKeys.checkIn });
  //   },
  // });
  return null;
}

/** Retained for compatibility with test/setup. Reminders are no longer suppressed by a session key. */
export function resetCheckInPrompts(): void { }

/**
 * Triggers a backend check via useEffect when opening the app after the user's last check,
 * and opens CheckInModal when reminders are found in the user's scope.
 */
export function useCheckInPrompt(): void {
  const { isManager, member } = useRole();
  const { scope, isAll } = useProjectScope(member.id);
  const { modal, drawerOpen, openModal, closeModal } = useModals();

  useEffect(() => {
    if (!member.id) return;
    if (isAll) {
      if (modal?.id === 'checkIn') closeModal();
      return;
    }
    if (modal || drawerOpen) return;

    let cancelled = false;
    const projectId = Number(scope);

    const checkScopedReminders = async () => {
      try {
        let reminders: PendingCheckIn[] = [];
        if (isManager) {
          reminders = await api.reminders.listPendingCheckIns(member.id, {
            projectId,
            scope: 'team',
          });
        }
        else {
          reminders = await api.reminders.listPendingCheckIns(member.id, {
            projectId,
            scope: 'self',
          });
        }

        if (cancelled) return;

        if (reminders.length > 0) {
          openModal({ id: 'checkIn' });
        }
      } catch {
        // Leave state clean when backend/repository is not connected yet.
      }
    };

    void checkScopedReminders();

    return () => {
      cancelled = true;
    };
  }, [member.id, isManager, scope, isAll, modal, drawerOpen, openModal, closeModal]);
}