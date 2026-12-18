import { Icon } from '@/components/ui';
import type { Task } from '@/types';
import { canDeleteTask, openChildOf, type BoardViewer } from './logic';

export function TaskStatusActions({
  task,
  allTasks,
  viewer,
  busy,
  onDelete,
}: {
  task: Task;
  allTasks: Task[];
  viewer: BoardViewer;
  busy: boolean;
  onDelete?: (task: Task) => void;
}) {
  const openChild = openChildOf(task, allTasks);
  const canDelete = Boolean(onDelete) && canDeleteTask(task, viewer);
  const deleteTitle = task.isPersonal ? 'Delete personal task' : 'Delete pending task';
  const deleteLabel = `${deleteTitle} "${task.title}"`;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {busy && (
        <span role="status" className="text-[11px] text-muted">
          Saving…
        </span>
      )}
      {!busy && task.status === 'pending-accept' && task.assigneeId !== viewer.memberId && (
        <span className="text-[11px] font-semibold text-amber flex items-center gap-1">
          <Icon name="clock" size={12} />
          Waiting for acceptance
        </span>
      )}
      {!busy &&
        task.status === 'in-review' &&
        (openChild ? (
          <span className="text-[10.5px] font-mono text-amber">
            Resolving rework ({openChild.id})
          </span>
        ) : !task.isPersonal && viewer.roles.get(task.projectId) !== 'manager' ? (
          <span className="text-muted font-medium text-[11px]">In manager review</span>
        ) : null)}
      {!busy && task.status === 'done' && (
        <span
          className="inline-flex items-center text-green"
          title="Completed"
          aria-label="Completed"
        >
          <Icon name="checkCircle2" size={14} className="text-green" />
        </span>
      )}
      {!busy && canDelete && (
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-transparent text-muted hover:border-red-border hover:bg-red-bg hover:text-red transition-colors cursor-pointer"
          aria-label={deleteLabel}
          title={deleteTitle}
          onClick={() => onDelete?.(task)}
        >
          <Icon name="trash" size={12} />
        </button>
      )}
    </div>
  );
}
