import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import type { PendingCheckIn, SummaryStatus, JobStatus, ExtractionStatusResponse } from '@/types';
import { apiRoot as API_URL, sessionConfig } from '@/services/api/client';

export function useNotifications() {
  const { member } = useRole();
  const user_id = member?.id;

  return useQuery({
    queryKey: [...queryKeys.notifications, user_id],
    queryFn: () => {
      console.log('Fetching notifications for user:', user_id);
      if (!user_id) {
        throw new Error('User ID is not available in session');
      }
      return api.notifications.listNotifications(user_id);
    },
    enabled: Boolean(user_id),
    refetchInterval: 30000,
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

                  const key = queryKeys.summaryStatus(project_id);
                  const previousStatus = queryClient.getQueryData<SummaryStatus>(key)?.status;
                  queryClient.setQueryData<SummaryStatus>(
                    key,
                    (previous) => ({
                      projectId: project_id,
                      status: status as JobStatus,
                      reason: previous?.reason ?? null,
                      latestCheckpointId: previous?.latestCheckpointId ?? null,
                      message: null,
                      updatedAt: new Date().toISOString(),
                    }),
                  );
                  if (status === 'completed' && previousStatus !== 'completed') {
                    void queryClient.invalidateQueries({ queryKey: queryKeys.projectCheckpoints(project_id), type: 'inactive' });
                  }
                }
              }
              else if (event.includes('event: extraction_status\ndata: idle') || event.includes('event: extraction_status\ndata: completed') || event.includes('event: extraction_status\ndata: failed') || event.includes('event: extraction_status\ndata: processing')) {
                const status = event.split('data: ')[1].trim();
                console.log('Received extraction_status event:', status);
                if (status && project_id) {
                  const key = queryKeys.extractionStatus(project_id);
                  const previousStatus = queryClient.getQueryData<ExtractionStatusResponse>(key)?.status;
                  queryClient.setQueryData<ExtractionStatusResponse>(
                    key,
                    () => ({
                      project_id: project_id,
                      status: status as JobStatus,
                      message: null,
                    }),
                  );
                  if (status === 'completed' && previousStatus !== 'completed') {
                    void queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
                  }
                }
              }
              else if (event.includes('event: reminder')) {
                console.log('Received reminder event');
                void Promise.all([
                  queryClient.invalidateQueries({
                    queryKey: queryKeys.checkIn,
                  }),
                ]);
              }
              else if (event.includes('event: task')) {
                console.log('Received task event');
                void Promise.all([
                  queryClient.invalidateQueries({
                    queryKey: queryKeys.tasks,
                  }),
                ]);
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

/** Invitations waiting for an answer, read or not, whichever view is selected. */
export function usePendingInvitationCount(): number {
  const { data = [] } = useNotifications();
  return data.filter((n) => n.invitationStatus === 'pending').length;
}

export function useMarkAllRead(user_id: number, projectIds: number[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => Promise.all(projectIds.map((id) => api.notifications.markAllRead(user_id, id))),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function usePendingCheckIns() {
  const { role, isManager, member } = useRole();

  const { scope } = useProjectScope(member.id);

  const projectId = Number(scope);
  return useQuery({
    queryKey: [...queryKeys.checkIn, role, member.id, scope],
    enabled: Boolean(member.id) && Number.isInteger(projectId) && projectId > 0,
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

/**
 * Triggers a backend check via useEffect when opening the app after the user's last check,
 * and opens CheckInModal when reminders are found in the user's scope.
 */
export function useCheckInPrompt(): void {
  const { member } = useRole();
  const { isAll } = useProjectScope(member.id);
  const { modal, drawerOpen, openModal, closeModal } = useModals();
  const { data: reminders = [], dataUpdatedAt } = usePendingCheckIns();

  useEffect(() => {
    if (!member.id) return;

    if (isAll) {
      if (modal?.id === 'checkIn') closeModal();
      return;
    }

    if (modal || drawerOpen) return;

    if (reminders.length > 0) {
      openModal({ id: 'checkIn' });
    }
  }, [
    member.id,
    isAll,
    modal,
    drawerOpen,
    openModal,
    closeModal,
    reminders.length,
    dataUpdatedAt,
  ]);
}
