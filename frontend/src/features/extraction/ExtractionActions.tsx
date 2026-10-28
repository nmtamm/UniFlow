import { Button } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useAutoAssign, useConfirmAll } from './useExtractionCommands';
import { useVisibleExtractedTasks } from './useExtraction';

export function AiSummaryButton() {
  const { openModal } = useModals();
  return (
    <Button
      icon="star"
      onClick={() => openModal({ id: 'aiSummary' })}
      title="Configure scope and AI model (consumes tokens)"
    >
      AI summary
    </Button>
  );
}

export function AutoAssignButton() {
  const { run, isPending } = useAutoAssign();
  return (
    <Button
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

export function ConfirmAllButton() {
  const { tasks } = useVisibleExtractedTasks();
  const confirmAll = useConfirmAll();
  const remaining = tasks.filter((t) => !t.confirmed).length;
  if (tasks.length > 0 && remaining === 0) {
    return (
      <Button variant="green" disabled>
        All confirmed ✓
      </Button>
    );
  }
  return (
    <Button variant="dark" onClick={() => confirmAll()} disabled={remaining === 0}>
      Confirm all ({remaining})
    </Button>
  );
}
