import { useRef, useState } from 'react';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys, type CreateTaskInput, type TaskDetail } from '@/services/api';
import { taskApiError } from '@/services/api/tasks';
import type { Member, Project, Purpose, Role, Sprint, Task, TaskStatus } from '@/types';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { canMoveTask, type BoardViewer } from './logic';
import { useRole } from '@/hooks/useRole';

export interface BoardProject {
  project: Project;
  role: Role;
  members: Member[];
  purposes: Purpose[];
  sprints: Sprint[];
}

const boardProjectKey = (userId: number, projectId: number) =>
  ['task-board-project', userId, projectId] as const;

export function useBoardRefresh(memberId: number) {
  const queryClient = useQueryClient();
  return async (
    projectId: number,
    options: { taskIds?: number[]; sprints?: boolean; purposes?: boolean } = {},
  ) => {
    const detailKeys = (options.taskIds ?? []).map(queryKeys.taskDetail);
    await Promise.all(detailKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    const keys: ReadonlyArray<readonly unknown[]> = [
      queryKeys.projectTasks(memberId, projectId),
      ...detailKeys,
      ...(options.sprints ? [queryKeys.sprints(projectId)] : []),
      ...(options.purposes
        ? [boardProjectKey(memberId, projectId), queryKeys.purposes(projectId)]
        : []),
    ];
    return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
}

export function useBoard() {
  const { session } = useSession();
  if (!session) throw new Error('The task board requires a signed-in session.');
  const member = session.member;
  const { projects, projectIds, scope, isAll, isLoading, isError, refetch } = useProjectScope(
    member.id,
  );
  const projectQueries = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: boardProjectKey(member.id, projectId),
      queryFn: async () => {
        const [role, members, purposes] = await Promise.all([
          api.projects.getProjectRole(member.id, projectId),
          api.projects.listMembers(member.id, projectId),
          api.tasks.listPurposes(member.id, projectId),
        ]);
        return {
          role:
            (typeof role === 'string' ? role : role?.role)?.toLowerCase() === 'manager'
              ? ('manager' as const)
              : ('member' as const),
          members,
          purposes: purposes ?? [],
        };
      },
    })),
  });
  const sprintQueries = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: [...queryKeys.sprints(projectId), member.id],
      queryFn: () => api.tasks.listSprints(member.id, projectId),
    })),
  });
  const taskQueries = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: queryKeys.projectTasks(member.id, projectId),
      queryFn: () => api.tasks.listTasks(member.id, projectId),
    })),
  });

  const boardProjects: BoardProject[] = [];
  const tasks: Task[] = [];
  for (const [index, projectId] of projectIds.entries()) {
    const project = projects.find(({ id }) => id === projectId);
    const info = projectQueries[index]?.data;
    if (!project || !info) continue;
    const projectSprints = sprintQueries[index]?.data ?? [];
    boardProjects.push({ project, ...info, sprints: projectSprints });
    const purposes = new Map(info.purposes.map((purpose) => [purpose.id, purpose.description]));
    const sprints = new Map(projectSprints.map((sprint) => [sprint.id, sprint.name]));
    for (const task of taskQueries[index]?.data ?? []) {
      if (task.projectId !== projectId) continue;
      tasks.push({
        ...task,
        purpose: task.purpose_id === null ? null : (purposes.get(task.purpose_id) ?? null),
        sprint:
          task.sprint_id === null
            ? null
            : (sprints.get(task.sprint_id) ?? `Sprint ${task.sprint_id}`),
      });
    }
  }
  const queries = [...projectQueries, ...sprintQueries, ...taskQueries];
  const roles = new Map(boardProjects.map(({ project, role }) => [project.id, role]));
  const viewer: BoardViewer = { memberId: member.id, roles };

  return {
    member,
    scope,
    isAll,
    boardProjects,
    tasks,
    viewer,
    isLoading: isLoading || queries.some((query) => query.isPending),
    hasError: isError || queries.some((query) => query.isError),
    retry: () => Promise.all([refetch(), ...queries.map((query) => query.refetch())]),
  };
}

export type MoveTask = (
  task: Task,
  status: TaskStatus,
  options?: { review?: string },
) => Promise<void>;

export function useBoardMoves(viewer: BoardViewer, tasks: Task[]) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const pending = useRef(new Set<number>());
  const [optimistic, setOptimistic] = useState<Record<number, TaskStatus>>({});

  const syncTaskDetailCache = (updated: Task) => {
    queryClient.setQueriesData<TaskDetail>(
      { queryKey: queryKeys.taskDetail(updated.id) },
      (previous) =>
        previous
          ? {
              ...previous,
              task: {
                ...previous.task,
                status: updated.status,
                review: updated.review,
              },
            }
          : previous,
    );
  };

  const move: MoveTask = async (task, status, options) => {
    if (pending.current.has(task.id) || !canMoveTask(task, status, viewer, tasks)) return;
    pending.current.add(task.id);
    setOptimistic((previous) => ({ ...previous, [task.id]: status }));
    const queryKey = queryKeys.projectTasks(viewer.memberId, task.projectId);
    try {
      const saved =
        task.status === 'pending-accept' && status === 'to-do'
          ? await api.tasks.acceptBoardTask(task.id, {
            userId: viewer.memberId,
            projectId: task.projectId,
          })
          : await api.tasks.updateTaskStatus(task, status, viewer.memberId, options?.review);

      await queryClient.cancelQueries({ queryKey: queryKeys.taskDetail(saved.id) });
      syncTaskDetailCache(saved);

      let autoCompletedParent: Task | undefined;
      if (saved.status === 'done' && task.parentId !== null) {
        await Promise.all([
          queryClient.refetchQueries({ queryKey, exact: true }),
          queryClient.invalidateQueries({ queryKey: queryKeys.taskDetail(task.parentId) }),
        ]);
        const latestTasks = queryClient.getQueryData<Task[]>(queryKey) ?? tasks;
        const parent = latestTasks.find(
          (item) => item.id === task.parentId && item.projectId === task.projectId,
        );
        const hasOtherOpenChild = latestTasks.some(
          (item) =>
            item.projectId === task.projectId &&
            item.id !== saved.id &&
            (item.parentId === task.parentId || item.id === parent?.childId) &&
            item.status !== 'done',
        );
        if (parent && !hasOtherOpenChild) {
          if (parent.status === 'done') {
            autoCompletedParent = parent;
          } else if (canMoveTask(parent, 'done', viewer, latestTasks.map((t) => (t.id === saved.id ? saved : t)))) {
            autoCompletedParent = await api.tasks.updateTaskStatus(
              parent,
              'done',
              viewer.memberId,
            );
            await Promise.all([
              queryClient.cancelQueries({ queryKey, exact: true }),
              queryClient.cancelQueries({ queryKey: queryKeys.taskDetail(parent.id) }),
            ]);
            queryClient.setQueryData<Task[]>(queryKey, (previous) =>
              previous?.map((item) =>
                item.id === autoCompletedParent!.id ? autoCompletedParent! : item,
              ),
            );
            syncTaskDetailCache(autoCompletedParent);
            await queryClient.invalidateQueries({ queryKey: queryKeys.taskDetail(parent.id) });
          }
        }
      } else {
        await queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData<Task[]>(queryKey, (previous) =>
          previous?.map((item) => (item.id === saved.id ? saved : item)),
        );
      }
      showToast(
        autoCompletedParent
          ? `Moved "${saved.title}" to Done. Parent task "${autoCompletedParent.title}" was automatically completed.`
          : `Moved "${saved.title}" to ${TASK_STATUS_LABEL[saved.status]}.`,
        'success',
      );
    } catch (error) {
      showToast(taskApiError(error, 'Could not update the task. Try again.'), 'warn');
    } finally {
      pending.current.delete(task.id);
      setOptimistic((previous) => {
        const next = { ...previous };
        delete next[task.id];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskDetail(task.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
    }
  };

  return { move, optimistic };
}

export function useCreateTask() {
  const queryClient = useQueryClient();
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) throw new Error('The task board requires a signed-in session.');
  return useMutation({
    mutationFn: (input: CreateTaskInput) => api.tasks.createTask(input, user_id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.tasks }),
        queryClient.invalidateQueries({ queryKey: queryKeys.inbox }),
        queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
      ]);
    },
  });
}

export function useDeleteBoardTask(userId: number) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  return useMutation({
    mutationFn: (task: Task) => api.tasks.deleteBoardTask(task, userId),
    onSuccess: async (_data, task) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.tasks });

      // Remove tasks from the task board
      queryClient.setQueriesData<Task[]>({ queryKey: queryKeys.tasks }, (previous) =>
        previous?.filter((item) => item.id !== task.id),
      );

      // Refetch in background
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.tasks }),
        queryClient.invalidateQueries({ queryKey: queryKeys.taskDetail(task.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.inbox }),
        queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
      ]);
    },
    onError: (error) => {
      showToast(taskApiError(error, 'Could not delete the task. Try again.'), 'warn');
    },
  });
}
