import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { useExtractedTaskActions } from './useExtraction';
import { useSession } from "@/hooks/useSession";

/** Assigns every extracted task to the member the AI ranked highest. */

export function useConfirmAll() {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds } = useProjectScope(user_id);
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
