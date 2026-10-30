import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useAutoAssign, useConfirmAll } from './useExtractionCommands';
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

export function AutoAssignButton({ size = 'sm' }: { size?: ButtonSize } = {}) {
  const { run, isPending } = useAutoAssign();
  return (
    <Button
      size={size}
      icon="userCheck"
      onClick={run}
      disabled={isPending}
      title="Assign extracted tasks to the members with the highest skill match"
    >
      Auto-assign tasks
    </Button>
  );
}

/** Opens the AI task division dialog; `compact` is the plain ghost style used on the board. */
export function TaskDivisionButton({ label, compact }: { label?: string; compact?: boolean }) {
  const { isManager } = useRole();
  const { openModal } = useModals();
  return (
    <Button
      variant={isManager && !compact ? 'primary' : 'ghost'}
      icon={!isManager ? 'chat' : compact ? 'userCheck' : 'star'}
      onClick={() => openModal({ id: 'taskDivision' })}
    >
      {label ?? (isManager ? 'AI task division' : 'My task feedback (Mode 2)')}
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
