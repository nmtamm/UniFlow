import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { queryKeys } from '@/services/api';
import { extractTaskRequest } from '@/services/api/extraction';
import { useProjectScope } from "@/hooks/useProjectScope";

export function AiSummaryButton({
  size = 'sm',
  variant = 'ghost',
}: {
  size?: ButtonSize;
  variant?: ButtonVariant;
} = {}) {
  const { openModal } = useModals();
  return (
    <Button
      size={size}
      variant={variant}
      icon="clayDocSummary"
      onClick={() => openModal({ id: 'aiSummary' })}
      title="Configure scope and AI model (consumes tokens)"
    >
      AI summary
    </Button>
  );
}


/** Top-bar action on the Task extraction screen: managers extract again, members refresh. */
export function ExtractTasksButton() {
  const { isManager, member } = useRole();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [isExtracting, setIsExtracting] = useState(false);

  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);

  async function handleExtractTasksClick(project_id: number) {
    setIsExtracting(true);

    try {
      console.log('Project ID', project_id);
      const result = await extractTaskRequest(user_id, project_id);

      // Refresh the extracted tasks query
      await queryClient.invalidateQueries({
        queryKey: queryKeys.extractedTasks,
      });

      if (result?.success === false) {
        showToast(result.message, 'info');
        return;
      }

      showToast(
        isManager
          ? 'AI Task Extraction completed! Staged new candidate tasks for review.'
          : 'Your extracted tasks are up to date.',
        isManager ? 'success' : 'info',
      );

    } catch (error) {
      console.error('Task extraction failed:', error);

      showToast(
        'Failed to extract tasks. Please try again.',
        'error',
      );

    } finally {
      setIsExtracting(false);
    }
  }

  return (
    <Button
      size="sm"
      variant={isManager ? 'primary' : 'ghost'}
      icon={isManager ? 'sparkles' : 'refresh'}
      spinning={isExtracting}
      disabled={isExtracting}
      onClick={() => handleExtractTasksClick(Number(scope))}
    >
      {isManager
        ? (isExtracting ? 'Extracting…' : 'Extract new tasks')
        : 'Refresh'}
    </Button>
  );
}