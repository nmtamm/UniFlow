import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import type { PendingCheckIn, SummaryStatus, JobStatus } from '@/types';
import { apiRoot as API_URL, sessionConfig } from '@/services/api/client';

/** How often the app asks the backend whether a new reminder is waiting. */
const CHECK_IN_POLL_MS = 1800_000;

export function useNotifications() {
  const { member } = useRole();
  const user_id = member?.id;

  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () => {
      console.log('Fetching notifications for user:', user_id);
      if (!user_id) {
        throw new Error('User ID is not available in session');
      }
      return api.notifications.listNotifications(user_id);
    },
    enabled: Boolean(user_id),
  });
}

export function useNotificationEvents() {
  const queryClient = useQueryClient();
  const { member } = useRole();
  const user_id = member?.id;

  const { scope } = useProjectScope(user_id ?? 0);
  const project_id = scope ? Number(scope) : null;

  useEffect(() => {
    if (!user_id || !project_id || !Number.isInteger(project_id) || project_id <= 0) {
      return;
    }

    const controller = new AbortController();

    async function connect() {
      let retryDelay = 1000;

      while (!controller.signal.aborted) {
        try {
          const response = await fetch(
            `${API_URL}/${user_id}/projects/${project_id}/stream`,
            {
              method: 'GET',
              headers: {
                ...sessionConfig().headers,
                Accept: 'text/event-stream',
              },
              signal: controller.signal,
            }
          );

          if (!response.ok) {
            throw new Error(`SSE connection failed: ${response.status}`);
          }

          if (!response.body) {
            throw new Error('SSE response body is unavailable');
          }

          console.log('SSE connection established:', response);

          // Reset retry delay after successful connection
          retryDelay = 1000;

          const reader = response.body.getReader();
          const decoder = new TextDecoder();

          let buffer = '';

          while (!controller.signal.aborted) {
            const { value, done } = await reader.read();

            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            const events = buffer.split(/\r?\n\r?\n/);
            buffer = events.pop() ?? '';

            for (const event of events) {
              // console.log('Received SSE event:', event);
              if (event.includes('event: notification')) {
                void Promise.all([
                  queryClient.invalidateQueries({
                    queryKey: queryKeys.notifications,
                  }),
                  queryClient.invalidateQueries({
                    queryKey: queryKeys.inbox,
                  }),
                ]);
              } else if (event.includes('event: summary_status\ndata: idle') || event.includes('event: summary_status\ndata: completed') || event.includes('event: summary_status\ndata: failed') || event.includes('event: summary_status\ndata: processing')) {
                const status = event.split('data: ')[1].trim();
                console.log('Received summary_status event:', status);
                if (status && project_id) {

                  queryClient.setQueryData<SummaryStatus>(
                    queryKeys.summaryStatus(project_id),
                    (previous) => ({
                      projectId: project_id,
                      status: status as JobStatus,
                      reason: previous?.reason ?? null,
                      latestCheckpointId: previous?.latestCheckpointId ?? null,
                      message: previous?.message ?? null,
                      updatedAt: new Date().toISOString(),
                    }),
                  );
                }
              }
            }
          }

          await reader.cancel().catch(() => { });

          if (!controller.signal.aborted) {
            console.warn('SSE connection closed. Reconnecting...');
          }

        } catch (error) {
          if (controller.signal.aborted) break;

          console.error('SSE connection error:', error);
        }

        if (controller.signal.aborted) break;

        console.log(`Retrying SSE connection in ${retryDelay}ms`);

        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, retryDelay);

          controller.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timeout);
              resolve();
            },
            { once: true }
          );
        });

        retryDelay = Math.min(retryDelay * 2, 30000);
      }
    }

    void connect();

    return () => {
      controller.abort();
    };

  }, [queryClient, user_id, project_id]);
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