import { Mascot } from '@/components/ui';
import type { MascotName } from '@/assets/mascots';
import { cn } from '@/utils/cn';
import type { KANBAN_STATUSES } from '@/utils/task';

type ColumnStatus = (typeof KANBAN_STATUSES)[number];

const EMPTY_MASCOTS: Record<ColumnStatus, MascotName> = {
  'pending-accept': 'gigi',
  'to-do': 'elli',
  'on-going': 'tori',
  'in-review': 'momo',
  done: 'leo',
};

export function KanbanEmptyState({
  status,
  className,
  mascotClassName,
}: {
  status: ColumnStatus;
  className: string;
  mascotClassName: string;
}) {
  return (
    <div className={cn('text-center text-ink-secondary text-xs', className)}>
      No tasks
      <div
        aria-hidden="true"
        className={cn('pointer-events-none mx-auto max-w-full select-none', mascotClassName)}
      >
        <Mascot name={EMPTY_MASCOTS[status]} variant="idle" size="fill" className="aspect-square" />
      </div>
    </div>
  );
}
