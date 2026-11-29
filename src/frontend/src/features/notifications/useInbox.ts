import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { api, queryKeys, type SendFeedbackInput } from '@/services/api';
import { taskBoardContractEnabled } from '@/services/api/tasks';
import { isManagerRole, visibleInbox, type InboxFilter } from './logic';

function useSignedInId(): number {
  const { session } = useSession();
  if (!session) throw new Error('The inbox requires a signed-in session');
  return session.member.id;
}

export function useProjectRoles(user_id: number, project_id: number) {
  return useQuery({
    queryKey: [...queryKeys.projectRoles, user_id, project_id],
    queryFn: () => api.projects.getProjectRole(user_id, project_id),
    enabled: project_id > 0,
  });
}

/** Cards for the signed-in person in the current project scope. */
export function useInbox(filter: InboxFilter = 'all') {
  const memberId = useSignedInId();
  const { projectIds } = useProjectScope(memberId);
  const roles = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: [...queryKeys.projectRoles, memberId, projectId],
      queryFn: () => api.projects.getProjectRole(memberId, projectId),
    })),
  });
  const taskQueries = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: [...queryKeys.tasks, 'board', memberId, projectId],
      queryFn: () => api.tasks.listTasks(memberId, projectId),
    })),
  });
  const query = useQuery({
    queryKey: [...queryKeys.inbox, memberId],
    queryFn: () => api.inbox.listInbox(memberId),
  });
  const managedProjects = new Set(
    projectIds.filter((_, index) => isManagerRole(roles[index]?.data)),
  );
  const completedTaskIds = new Set(
    taskQueries.flatMap((taskQuery) =>
      (taskQuery.data ?? []).filter((task) => task.status === 'done').map((task) => task.id),
    ),
  );
  const items = visibleInbox(
    query.data ?? [],
    { memberId, projectIds, managedProjects, completedTaskIds },
    filter,
  );
  const managesAny = managedProjects.size > 0;
  return { ...query, items, managesAny };
}

export function useInboxUnreadCount(): number {
  return useInbox().items.filter((item) => item.unread).length;
}

export function useTaskDetail(taskId: number, projectId?: number) {
  const memberId = useSignedInId();
  const { activeProject, projects, isLoading } = useProjectScope(memberId);
  const resolvedProjectId =
    projectId ?? (taskBoardContractEnabled() ? undefined : activeProject?.id);

  return useQuery({
    queryKey: [...queryKeys.taskDetail(taskId), memberId, resolvedProjectId],
    queryFn: async () => {
      if (
        !taskBoardContractEnabled() &&
        resolvedProjectId !== undefined &&
        !projects.some(({ id }) => id === resolvedProjectId)
      ) {
        throw new Error('This project is unavailable in your workspace.');
      }
      const scope =
        resolvedProjectId === undefined
          ? undefined
          : { userId: memberId, projectId: resolvedProjectId };
      const detail = await api.inbox.getTaskDetail(taskId, scope);
      if (resolvedProjectId !== undefined && detail.task.projectId !== resolvedProjectId) {
        throw new Error('This task does not belong to the selected project.');
      }
      return detail;
    },
    enabled:
      Number.isSafeInteger(taskId) && taskId > 0 && (taskBoardContractEnabled() || !isLoading),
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
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
    },
  });
}

export function useInboxActions(projectId: number) {
  const memberId = useSignedInId();
  type FeedbackAction = Parameters<typeof api.inbox.answerFeedback>[0];
  type FeedbackTarget = Pick<FeedbackAction, 'taskId' | 'feedbackId' | 'note'>;

  const markRead = useInboxMutation(() => api.inbox.markInboxRead(memberId, projectId));
  const accept = useInboxMutation((taskId: number) =>
    api.tasks.acceptBoardTask(taskId, { userId: memberId, projectId }),
  );
  const sendFeedback = useInboxMutation((input: SendFeedbackInput) =>
    api.inbox.sendTaskFeedback({ projectId, ...input }),
  );
  const reply = useInboxMutation((input: FeedbackTarget) =>
    api.inbox.answerFeedback({ ...input, action: 'closed' }),
  );
  const reject = useInboxMutation((input: FeedbackTarget) =>
    api.inbox.answerFeedback({ ...input, action: 'reject' }),
  );
  const resend = useInboxMutation(
    (input: FeedbackTarget & NonNullable<FeedbackAction['changes']>) => {
      const { taskId, feedbackId, note, ...changes } = input;
      return api.inbox.answerFeedback({ taskId, feedbackId, note, action: 'resend', changes });
    },
  );
  return { markRead, accept, sendFeedback, reply, resend, reject };
}

/** Marks every visible unread card as read. */
export function useMarkInboxAllRead() {
  const memberId = useSignedInId();
  const { items } = useInbox();
  const unread = items.filter((item) => item.unread);
  const mark = useInboxMutation(async () => {
    const projects = new Set(unread.map((item) => item.projectId));
    await Promise.all(
      [...projects].map((projectId) => api.inbox.markInboxRead(memberId, projectId)),
    );
  });
  return { run: () => mark.mutateAsync(), unread: unread.length };
}
