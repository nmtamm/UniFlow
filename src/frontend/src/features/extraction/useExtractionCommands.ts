import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { useExtractedTaskActions } from './useExtraction';
import { useSession } from "@/hooks/useSession";

/** Assigns every extracted task to the member the AI ranked highest. */
export function useAutoAssign() {
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds } = useProjectScope(clean_user_id || '');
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
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds } = useProjectScope(clean_user_id || '');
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
