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
 * The reminders aimed at this person (UC 2.13): their own tasks waiting on them, plus —
 * for a manager — the tasks waiting for their review. A manager holds both roles, so both
 * windows are fetched and merged. Polled so a reminder the sweep raises shows up on its own.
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
      if (!isManager) return mine;
      const toReview = await api.reminders.listPendingCheckIns(member.id, {
        projectId,
        scope: 'team',
      });
      return [...mine, ...toReview];
    },
    refetchInterval: CHECK_IN_POLL_MS,
    refetchOnWindowFocus: true,
  });
}

/** The tasks waiting for the signed-in manager's review. */
export function useReviewCheckIns(): PendingCheckIn[] {
  const { data = [] } = usePendingCheckIns();
  return data.filter((item) => item.audience === 'manager');
}

/** The first reminder waiting, for the places that only show one. */
export function usePendingCheckIn() {
  const query = usePendingCheckIns();
  return { ...query, data: query.data?.[0] ?? null };
}

/** The reminders the signed-in person must answer themselves, not the ones to review. */
export function useMyPendingCheckIns(): PendingCheckIn[] {
  const { member } = useRole();
  const { data = [] } = usePendingCheckIns();
  return data.filter((item) => item.audience === 'member' && item.memberId === member.id);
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
  const { member } = useRole();
  return useCheckInMutation(
    ({ taskId, response, note }: { taskId: number; response: CheckInResponse; note?: string }) =>
      api.reminders.respondToCheckIn(member.id, taskId, response, note),
  );
}

/** One project's reminder cadence. Only a manager of that project may read it. */
export function useReminderSettings(projectId: number | undefined) {
  const { isManager, member } = useRole();
  return useQuery({
    queryKey: queryKeys.reminderSettings(projectId ?? 0),
    queryFn: () => api.reminders.getReminderSettings(member.id, projectId as number),
    enabled: isManager && projectId !== undefined,
  });
}

export function useUpdateReminderSettings(projectId: number | undefined) {
  const queryClient = useQueryClient();
  const { member } = useRole();
  return useMutation({
    mutationFn: (intervalMinutes: number) =>
      api.reminders.updateReminderSettings(member.id, projectId as number, intervalMinutes),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.reminderSettings(projectId ?? 0), settings);
      // The cadence changes every reminder's next_reminder_at.
      queryClient.invalidateQueries({ queryKey: queryKeys.checkIn });
    },
  });
}

/**
 * Which prompts have already interrupted this page load.
 *
 * Deliberately in memory rather than sessionStorage: that survives a reload, which left a
 * still-unanswered reminder silently hidden after every refresh. A reload is a deliberate
 * act, so it earns one prompt again; moving between screens does not, since the module
 * keeps its state while the app stays loaded.
 */
const prompted = new Set<string>();

/** A later attempt of the same reminder counts as a new prompt, so it may open again. */
function promptId(checkIn: PendingCheckIn): string {
  return `${checkIn.taskId}:${checkIn.attempt}`;
}

/** Drops the record of what has been prompted. For tests. */
export function resetCheckInPrompts(): void {
  prompted.clear();
}

/**
 * Opens the check-in prompt by itself the first time one of the signed-in person's reminders
 * arrives, and never twice for the same attempt in one page load. Mounted once, inside the
 * signed-in shell.
 */
export function useCheckInPrompt(): void {
  const mine = useMyPendingCheckIns();
  const { modal, drawerOpen, openModal } = useModals();
  const next = mine[0];

  useEffect(() => {
    if (!next || modal || drawerOpen) return;
    const id = promptId(next);
    if (prompted.has(id)) return;
    prompted.add(id);
    openModal({ id: 'checkIn', taskId: next.taskId });
  }, [next, modal, drawerOpen, openModal]);
}
