import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import type { CheckInResponse, PendingCheckIn } from '@/types';

/** How often the app asks the backend whether a new reminder is waiting. */
const CHECK_IN_POLL_MS = 60_000;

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
 * Reminders waiting for an answer (UC 2.13). A member sees their own; a manager also sees
 * their team's, read-only. Polled so a reminder raised by the scheduler shows up on its own.
 */
export function usePendingCheckIns() {
  const { role, isManager, member } = useRole();
  const { scope, isAll } = useProjectScope(member.id);
  const projectId = isAll ? undefined : Number(scope);
  return useQuery({
    queryKey: [...queryKeys.checkIn, role, member.id, scope],
    queryFn: () =>
      api.reminders.listPendingCheckIns(member.id, {
        projectId,
        scope: isManager ? 'team' : 'self',
      }),
    refetchInterval: CHECK_IN_POLL_MS,
    refetchOnWindowFocus: true,
  });
}

/** The first reminder waiting, for the places that only show one. */
export function usePendingCheckIn() {
  const query = usePendingCheckIns();
  return { ...query, data: query.data?.[0] ?? null };
}

/** The signed-in person's own reminders, excluding a manager's view of their team. */
export function useMyPendingCheckIns(): PendingCheckIn[] {
  const { member } = useRole();
  const { data = [] } = usePendingCheckIns();
  return data.filter((item) => item.memberId === member.id);
}

/** Refreshes the check-in prompt, the board and the inbox after any answer. */
function useCheckInMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.checkIn });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useRespondToCheckIn() {
  return useCheckInMutation(
    ({
      reminderId,
      response,
      note,
    }: {
      reminderId: number;
      response: Exclude<CheckInResponse, 'snooze'>;
      note?: string;
    }) => api.reminders.respondToCheckIn(reminderId, response, note),
  );
}

export function useSnoozeCheckIn() {
  return useCheckInMutation(({ reminderId, minutes }: { reminderId: number; minutes?: number }) =>
    api.reminders.snoozeCheckIn(reminderId, minutes),
  );
}

const PROMPTED_KEY = 'uniflow.checkin.prompted';

/** A later attempt of the same reminder counts as a new prompt, so it may open again. */
function promptId(checkIn: PendingCheckIn): string {
  return `${checkIn.reminderId}:${checkIn.attempt}`;
}

function alreadyPrompted(id: string): boolean {
  try {
    return (sessionStorage.getItem(PROMPTED_KEY) ?? '').split(',').includes(id);
  } catch {
    return false;
  }
}

function rememberPrompted(id: string): void {
  try {
    const seen = (sessionStorage.getItem(PROMPTED_KEY) ?? '').split(',').filter(Boolean);
    sessionStorage.setItem(PROMPTED_KEY, [...seen, id].join(','));
  } catch {
    // A blocked sessionStorage only means the prompt may open again; nothing to recover from.
  }
}

/**
 * Opens the check-in prompt by itself the first time one of the signed-in person's reminders
 * arrives, and never twice for the same attempt. Mounted once, inside the signed-in shell.
 */
export function useCheckInPrompt(): void {
  const mine = useMyPendingCheckIns();
  const { modal, drawerOpen, openModal } = useModals();
  const next = mine[0];

  useEffect(() => {
    if (!next || modal || drawerOpen) return;
    const id = promptId(next);
    if (alreadyPrompted(id)) return;
    rememberPrompted(id);
    openModal({ id: 'checkIn', reminderId: next.reminderId });
  }, [next, modal, drawerOpen, openModal]);
}
