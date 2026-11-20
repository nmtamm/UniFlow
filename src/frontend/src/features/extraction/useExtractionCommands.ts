import { useToast } from '@/hooks/useToast';
import { useExtractedTaskActions } from './useExtraction';

/** Assigns every extracted task to the member the AI ranked highest. */

export function useConfirmAll() {
  const { confirmAll } = useExtractedTaskActions();
  const showToast = useToast();
  return (onDone?: () => void) =>
    confirmAll.mutate(undefined, {
      onSuccess: () => {
        showToast('All extracted tasks confirmed and synced to the task board!', 'success');
        onDone?.();
      },
      onError: (error) => showToast(error.message, 'warn'),
    });
}
