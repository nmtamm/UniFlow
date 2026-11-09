import { Button, Icon } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import type { Task, TaskStatus } from '@/types';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { useTaskActions } from './useBoard';

/** The status buttons shown on a card and in its detail dialog. */
export function TaskStatusActions({ task, childPending }: { task: Task; childPending: boolean }) {
  const { isManager } = useRole();
  const showToast = useToast();
  const { move, requestRework } = useTaskActions();

  const moveTo = (status: TaskStatus) => {
    showToast(`Moved "${task.title}" to ${TASK_STATUS_LABEL[status]}.`, 'info');
    move.mutate(
      { taskId: task.id, status },
      {
        onSuccess: ({ finishedParent }) => {
          if (finishedParent) {
            showToast(
              `Child task ${task.id} finished! Parent task ${finishedParent.id} ("${finishedParent.title}") automatically moved to Done.`,
              'success',
            );
          }
        },
        onError: () => {
          showToast(`Failed to move "${task.title}".`, 'warn');
        },
      },
    );
  };

  const rework = () =>
    requestRework.mutate(task.id, {
      onSuccess: (created) =>
        showToast(
          `Created rework task ${created.id} (parent: ${task.id}). ${task.id} will finish once ${created.id} finishes.`,
          'warn',
        ),
    });

  const busy = move.isPending || requestRework.isPending;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {task.status === 'todo' && (
        <Button
          size="xs"
          variant="primary"
          icon="play"
          disabled={busy}
          onClick={() => moveTo('in_progress')}
        >
          Start task
        </Button>
      )}
      {task.status === 'in_progress' && (
        <Button
          size="xs"
          variant="amber"
          icon="arrowUpRight"
          disabled={busy}
          onClick={() => moveTo('in_review')}
        >
          Send to review
        </Button>
      )}
      {task.status === 'in_review' &&
        (childPending ? (
          <span className="text-[10.5px] font-mono text-amber">
            Resolving rework ({task.childId})
          </span>
        ) : isManager ? (
          <>
            <Button
              size="xs"
              variant="green"
              icon="check"
              aria-label="✓ Approve"
              disabled={busy}
              onClick={() => moveTo('done')}
            >
              Approve
            </Button>
            <Button size="xs" variant="red" icon="rotateCcw" disabled={busy} onClick={rework}>
              Request rework
            </Button>
          </>
        ) : (
          <span className="text-muted font-medium text-[11px]">In manager review</span>
        ))}
      {task.status === 'done' && (
        <span
          className="inline-flex items-center text-green"
          title="Completed"
          aria-label="Completed"
        >
          <Icon name="checkCircle2" size={14} className="text-green" />
        </span>
      )}
    </div>
  );
}
