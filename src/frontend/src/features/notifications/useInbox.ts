import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { api, queryKeys, type SendFeedbackInput } from '@/services/api';
import { type InboxFilter, isManagerOf, visibleInbox } from './logic';
import { useMarkAllRead, useNotifications } from './useNotifications';
import type { Task } from '@/types';

function useSignedInId(): number {
  const { session } = useSession();
  if (!session) throw new Error('The inbox requires a signed-in session');
  return session.member.id;
}

export function useProjectRoles(user_id: number, project_id: number) {
  return useQuery({ queryKey: queryKeys.projectRoles, queryFn: () => api.projects.listProjectRoles(user_id, project_id) });
}

/** Cards for the signed-in person in the current project scope. */
export function useInbox(filter: InboxFilter = 'all') {
  const memberId = useSignedInId();
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds, scope } = useProjectScope(user_id);
  const { data: roles } = useProjectRoles(user_id, Number(scope));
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
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  return useQuery({ queryKey: queryKeys.taskFeedback, queryFn: () => api.inbox.listTaskFeedback(user_id) });
}

export function useTaskDetail(taskId: number) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);

  return useQuery({
    queryKey: queryKeys.taskDetail(taskId),
    queryFn: () => api.inbox.getTaskDetail(user_id, Number(scope), taskId),
    retry: false,
  });
}

/** Refreshes the inbox, the task detail and the board after any inbox change. */
export function useInboxMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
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
  const session = useSession();
  const user_id = session?.session?.member.id;

  if (!user_id) {
    throw new Error('User ID is not available in session');
  }

  const { scope } = useProjectScope(user_id);
  const projectId = Number(scope);

  // Declare mutations independently
  const markRead = useInboxMutation((ids: number[]) =>
    api.inbox.markInboxRead(user_id, Number(scope), ids)
  );

  const accept = useInboxMutation((taskId: number) =>
    api.inbox.acceptTask(user_id, projectId, taskId)
  );

  const sendFeedback = useInboxMutation(
    (input: Omit<SendFeedbackInput, 'fromId'>) =>
      api.inbox.sendTaskFeedback(user_id, projectId, {
        ...input,
        fromId: memberId,
      })
  );

  const resend = useInboxMutation(
    (v: {
      feedbackId: number;
      taskId: number;
      title: string;
      description: string;
      assigneeId: number;
      purpose_id: number;
      sprint_id: number;
      dueDate: string;
      note: string;
    }) =>
      api.inbox.resendTask(
        v.feedbackId,
        memberId,
        {
          title: v.title,
          description: v.description,
          assigneeId: v.assigneeId,
          purpose_id: v.purpose_id,
          sprint_id: v.sprint_id,
          dueDate: v.dueDate,
          note: v.note,
        },
        projectId,
        v.taskId
      )
  );

  const reject = useInboxMutation(
    (v: {
      feedbackId: number;
      taskId: number;
      note: string;
    }) =>
      api.inbox.rejectFeedback(
        v.feedbackId,
        memberId,
        v.note,
        projectId,
        v.taskId
      )
  );

  return {
    markRead,
    accept,
    sendFeedback,
    resend,
    reject,
  };
}


/** Marks every visible unread card as read. */
export function useMarkInboxAllRead() {
  const { items } = useInbox();
  const { markRead } = useInboxActions();
  const unread = items.filter((item) => item.unread).map((item) => item.id);
  return {
    run: () => markRead.mutateAsync(unread),
    unread: unread.length,
  };
}
