import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { useExtractedTaskActions } from './useExtraction';

/** Assigns every extracted task to the member the AI ranked highest. */
export function useAutoAssign() {
  const { projectIds } = useProjectScope();
  const { autoAssign } = useExtractedTaskActions();
  const showToast = useToast();
  return {
    run: () =>
      autoAssign.mutate(projectIds, {
        onSuccess: () =>
          showToast(
            'AI auto-assign complete! All tasks matched to highest-fit team members.',
            'success',
          ),
      }),
    isPending: autoAssign.isPending,
  };
}

export function useConfirmAll() {
  const { projectIds } = useProjectScope();
  const { confirmAll } = useExtractedTaskActions();
  const showToast = useToast();
  return (onDone?: () => void) =>
    confirmAll.mutate(projectIds, {
      onSuccess: () => {
        showToast('All extracted tasks confirmed and synced to the task board!', 'success');
        onDone?.();
      },
    });
}
