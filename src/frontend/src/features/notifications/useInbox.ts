import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { api, queryKeys, type SendFeedbackInput } from '@/services/api';
import { type InboxFilter, isManagerOf, visibleInbox } from './logic';

function useSignedInId(): string {
  const { session } = useSession();
  if (!session) throw new Error('The inbox requires a signed-in session');
  return session.member.id;
}

export function useProjectRoles() {
  return useQuery({ queryKey: queryKeys.projectRoles, queryFn: () => api.projects.listProjectRoles });
}

/** Cards for the signed-in person in the current project scope. */
export function useInbox(filter: InboxFilter = 'all') {
  const memberId = useSignedInId();
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds } = useProjectScope(clean_user_id || '');
  const { data: roles = {} } = useProjectRoles();
  const query = useQuery({
    queryKey: [...queryKeys.inbox, memberId],
    queryFn: () => api.inbox.listInbox(memberId),
  });
  const items = useMemo(
    () => visibleInbox(query.data ?? [], { memberId, projectIds, roles }, filter),
    [query.data, memberId, projectIds, roles, filter],
  );
  const managesAny = projectIds.some((id) => isManagerOf(roles, id, memberId));
  return { ...query, items, managesAny };
}

export function useInboxUnreadCount(): number {
  return useInbox().items.filter((item) => item.unread).length;
}

export function useTaskFeedbackList() {
  return useQuery({ queryKey: queryKeys.taskFeedback, queryFn: api.inbox.listTaskFeedback });
}

export function useTaskDetail(taskId: string) {
  return useQuery({
    queryKey: queryKeys.taskDetail(taskId),
    queryFn: () => api.inbox.getTaskDetail(taskId),
    retry: false,
  });
}

/** Refreshes the inbox, the task detail and the board after any inbox change. */
function useInboxMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
    },
  });
}

export function useInboxActions() {
  const memberId = useSignedInId();
  return {
    markRead: useInboxMutation((ids: string[]) => api.inbox.markInboxRead(ids)),
    /** The assignee accepts an assigned task; it moves to the board. */
    accept: useInboxMutation((taskId: string) => api.inbox.acceptTask(taskId)),
    sendFeedback: useInboxMutation((input: Omit<SendFeedbackInput, 'fromId'>) =>
      api.inbox.sendTaskFeedback({ ...input, fromId: memberId }),
    ),
    resend: useInboxMutation((v: { feedbackId: string; dueDate: string; note: string }) =>
      api.inbox.resendTask(v.feedbackId, memberId, { dueDate: v.dueDate, note: v.note }),
    ),
    reject: useInboxMutation((v: { feedbackId: string; note: string }) =>
      api.inbox.rejectFeedback(v.feedbackId, memberId, v.note),
    ),
  };
}

/** Marks every visible unread card as read. */
export function useMarkInboxAllRead() {
  const { items } = useInbox();
  const { markRead } = useInboxActions();
  const unread = items.filter((item) => item.unread).map((item) => item.id);
  return { run: () => markRead.mutate(unread), unread: unread.length };
}
