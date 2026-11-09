import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { queryKeys } from '@/services/api';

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
  const { isManager } = useRole();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [isExtracting, setIsExtracting] = useState(false);

  const run = () => {
    setIsExtracting(true);
    setTimeout(() => {
      setIsExtracting(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
      showToast(
        isManager
          ? 'AI Task Extraction completed! Staged new candidate tasks for review.'
          : 'Your extracted tasks are up to date.',
        isManager ? 'success' : 'info',
      );
    }, 600);
  };

  return (
    <Button
      size="sm"
      variant={isManager ? 'primary' : 'ghost'}
      icon={isManager ? 'sparkles' : 'refresh'}
      spinning={isExtracting}
      disabled={isExtracting}
      onClick={run}
    >
      {isManager ? (isExtracting ? 'Extracting…' : 'Extract new tasks') : 'Refresh'}
    </Button>
  );
}
