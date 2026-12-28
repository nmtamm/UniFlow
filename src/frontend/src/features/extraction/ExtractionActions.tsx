import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useExtractionStatus } from './useExtraction';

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

export function TaskDivisionButton({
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
      icon="star"
      onClick={() => openModal({ id: 'taskDivision' })}
      title="Review AI task division and approve candidates"
    >
      Task division
    </Button>
  );
}

/** Top-bar action on the Task extraction screen: managers extract again, members refresh. */
export function ExtractTasksButton() {
  const { isManager, enabled, isExtracting, triggerExtraction } =
    useExtractionStatus();

  return (
    <Button
      size="sm"
      variant={isManager ? 'primary' : 'ghost'}
      icon={isManager ? 'sparkles' : 'refresh'}
      spinning={isExtracting}
      disabled={!enabled || isExtracting}
      onClick={triggerExtraction}
    >
      {isManager
        ? isExtracting
          ? 'Extracting…'
          : 'Extract new tasks'
        : 'Refresh'}
    </Button>
  );
}