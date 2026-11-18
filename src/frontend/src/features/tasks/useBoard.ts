import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import type { NewTaskInput, Task, TaskStatus } from '@/types';

export function useTasks(user_id: number, project_id: number) {
  return useQuery({ queryKey: queryKeys.tasks, queryFn: () => api.tasks.listTasks(user_id, project_id) });
}

export function useSprintState() {
  return useQuery({ queryKey: queryKeys.sprintState, queryFn: api.tasks.getSprintState });
}

/** Board changes also affect the calendar, check-ins and the notification list. */
function useBoardMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
    },
  });
}

export function useTaskActions() {
  const queryClient = useQueryClient();

  const move = useMutation({
    mutationFn: (v: { taskId: number; status: TaskStatus }) =>
      api.tasks.updateTaskStatus(v.taskId, v.status),
    onMutate: ({ taskId, status }) => {
      const previousTasks = queryClient.getQueryData<Task[]>(queryKeys.tasks);

      queryClient.setQueryData<Task[]>(queryKeys.tasks, (old = []) =>
        old.map((t) => (t.id === taskId ? { ...t, status } : t)),
      );

      queryClient.cancelQueries({ queryKey: queryKeys.tasks });

      return { previousTasks };
    },
    onError: (_err, _newStatus, context) => {
      if (context?.previousTasks) {
        queryClient.setQueryData(queryKeys.tasks, context.previousTasks);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
    },
  });

  return {
    move,
    requestRework: useBoardMutation(api.tasks.requestRework),
    create: useBoardMutation((input: NewTaskInput) => api.tasks.createTask(input)),
    autoOrderSprints: useBoardMutation(api.tasks.autoOrderSprints),
  };
}
