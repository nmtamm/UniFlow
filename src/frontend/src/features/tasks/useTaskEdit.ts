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
  /** Files picked in the browser; uploaded in one multipart request on Save. */
  files: File[];
  removals: number[];
}

/** What actually reached the server, so the panel can drop exactly the parts that landed. */
export interface TaskEditOutcome {
  /** How many plan fields were written: counted per field so the toast matches the header. */
  savedFields: number;
  added: string[];
  /** How many files the upload request stored; all of them, or none, since it is one call. */
  uploaded: number;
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
    mutationFn: async ({ metadata, adds, files, removals }) => {
      const outcome: TaskEditOutcome = { savedFields: 0, added: [], uploaded: 0, removed: [] };
      try {
        if (metadata) {
          await api.tasks.updateTaskMetadata(task.id, metadata, userId, projectId);
          outcome.savedFields = Object.keys(metadata).length;
        }
        for (const link of adds) {
          await api.tasks.addTaskResource(task.id, link, userId, projectId);
          outcome.added.push(link);
        }
        // One request for all of them, so the upload either lands whole or not at all and
        // the panel never has to guess which files it may still retry.
        if (files.length > 0) {
          await api.tasks.uploadTaskResourceFiles(task.id, files, userId, projectId);
          outcome.uploaded = files.length;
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
      const applied =
        outcome.savedFields + outcome.added.length + outcome.uploaded + outcome.removed.length;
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
