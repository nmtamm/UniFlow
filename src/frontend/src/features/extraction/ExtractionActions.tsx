import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useConfirmAll } from './useExtractionCommands';
import { useVisibleExtractedTasks } from './useExtraction';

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

export function ConfirmAllButton({ size = 'sm' }: { size?: ButtonSize } = {}) {
  const { tasks } = useVisibleExtractedTasks();
  const confirmAll = useConfirmAll();
  const remaining = tasks.filter((t) => !t.confirmed).length;
  if (tasks.length > 0 && remaining === 0) {
    return (
      <Button size={size} variant="green" disabled>
        All confirmed ✓
      </Button>
    );
  }
  return (
    <Button size={size} variant="primary" onClick={() => confirmAll()} disabled={remaining === 0}>
      Confirm all ({remaining})
    </Button>
  );
}
