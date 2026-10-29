import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import type { NewTaskInput, TaskStatus } from '@/types';

export function useTasks() {
  return useQuery({ queryKey: queryKeys.tasks, queryFn: api.tasks.listTasks });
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
    },
  });
}

export function useTaskActions() {
  return {
    move: useBoardMutation((v: { taskId: string; status: TaskStatus }) =>
      api.tasks.updateTaskStatus(v.taskId, v.status),
    ),
    requestRework: useBoardMutation(api.tasks.requestRework),
    create: useBoardMutation((input: NewTaskInput) => api.tasks.createTask(input)),
    autoOrderSprints: useBoardMutation(api.tasks.autoOrderSprints),
  };
}
