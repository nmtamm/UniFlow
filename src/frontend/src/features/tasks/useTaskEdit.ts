import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys, type TaskResource, type UpdateTaskMetadataInput } from '@/services/api';
import { taskApiError, taskEditEnabled } from '@/services/api/tasks';
import { useBoardRefresh } from './useBoard';

/**
 * A task's links with the id each one needs to be removed. The board's task endpoints only
 * carry the URLs, so an edit view has to read this separately.
 */
export function useTaskResources(taskId: number, userId: number, enabled: boolean, projectId: number) {
  return useQuery<TaskResource[]>({
    queryKey: queryKeys.taskResources(taskId),
    queryFn: () => api.tasks.listTaskResources(taskId, userId, projectId),
    enabled: enabled && taskEditEnabled(),
  });
}

/** Everything one Save has to send. Each part is skipped when the person changed nothing in it. */
export interface TaskEditCommit {
  metadata?: UpdateTaskMetadataInput;
  adds: string[];
  removals: number[];
}

/** What actually reached the server, so the panel can drop exactly the parts that landed. */
export interface TaskEditOutcome {
  /** How many plan fields were written: counted per field so the toast matches the header. */
  savedFields: number;
  added: string[];
  removed: number[];
  failure?: string;
}

/**
 * Applies a whole draft in one go: the sprint and purpose first, then the links.
 *
 * The three endpoints are separate, so a save can land halfway. Rather than claim success,
 * this stops at the first refusal and reports how far it got; the panel keeps whatever is
 * left so the person can retry it instead of retyping.
 */
export function useSaveTaskEdits(task: { id: number; projectId: number }, userId: number, projectId: number) {
  const refresh = useBoardRefresh(userId);
  const queryClient = useQueryClient();
  const showToast = useToast();

  return useMutation<TaskEditOutcome, Error, TaskEditCommit>({
    mutationFn: async ({ metadata, adds, removals }) => {
      const outcome: TaskEditOutcome = { savedFields: 0, added: [], removed: [] };
      try {
        if (metadata) {
          await api.tasks.updateTaskMetadata(task.id, metadata, userId, projectId);
          outcome.savedFields = Object.keys(metadata).length;
        }
        for (const link of adds) {
          await api.tasks.addTaskResource(task.id, link, userId, projectId);
          outcome.added.push(link);
        }
        for (const resourceId of removals) {
          await api.tasks.removeTaskResource(task.id, resourceId, userId, projectId);
          outcome.removed.push(resourceId);
        }
      } catch (error) {
        outcome.failure = taskApiError(error, 'Could not save every change.');
      }
      return outcome;
    },
    onSuccess: async (outcome) => {
      const applied = outcome.savedFields + outcome.added.length + outcome.removed.length;
      if (outcome.failure) {
        showToast(
          applied === 0
            ? outcome.failure
            : `Saved ${applied} of your changes, then stopped: ${outcome.failure}`,
          'warn',
        );
      } else if (applied === 1) {
        showToast('Saved the change.', 'success');
      } else if (applied > 1) {
        showToast(`Saved ${applied} changes.`, 'success');
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.taskResources(task.id) });
      await refresh(task.projectId, { taskIds: [task.id], sprints: true, purposes: true });
    },
    onError: (error) => showToast(taskApiError(error, 'Could not save your changes.'), 'warn'),
  });
}
