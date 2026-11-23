import { Button, Icon } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { taskReworkEnabled } from '@/services/api/tasks';
import type { Task } from '@/types';
import { canMoveTask, canRequestRework, openChildOf, type BoardViewer } from './logic';
import type { MoveTask } from './useBoard';

export function TaskStatusActions({
  task,
  allTasks,
  viewer,
  move,
  busy,
  onRework,
  onOpen,
}: {
  task: Task;
  allTasks: Task[];
  viewer: BoardViewer;
  move: MoveTask;
  busy: boolean;
  onRework?: (task: Task) => void;
  onOpen?: () => void;
}) {
  const showToast = useToast();
  const openChild = openChildOf(task, allTasks);
  const can = (status: Task['status']) => canMoveTask(task, status, viewer, allTasks);
  const canRework = taskReworkEnabled() && Boolean(onRework);
  const reworkUnavailable = 'Requesting rework is currently unavailable.';

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {busy && (
        <span role="status" className="text-[11px] text-muted">
          Saving…
        </span>
      )}
      {!busy && can('on-going') && (
        <Button size="xs" variant="primary" icon="play" onClick={() => void move(task, 'on-going')}>
          Start task
        </Button>
      )}
      {!busy && can('in-review') && (
        <Button
          size="xs"
          variant="amber"
          icon="arrowUpRight"
          onClick={() => void move(task, 'in-review')}
        >
          Send to review
        </Button>
      )}
      {!busy &&
        task.status === 'in-review' &&
        (openChild ? (
          <span className="text-[10.5px] font-mono text-amber">
            Resolving rework ({openChild.id})
          </span>
        ) : can('done') ? (
          onOpen ? (
            <Button size="xs" variant="primary" icon="eye" onClick={onOpen}>
              Review task
            </Button>
          ) : (
            <>
              <Button
                size="xs"
                variant="green"
                icon="check"
                aria-label={task.isPersonal ? 'Complete task' : '✓ Approve'}
                onClick={() => void move(task, 'done')}
              >
                {task.isPersonal ? 'Complete' : 'Approve'}
              </Button>
              {canRequestRework(task, viewer, allTasks) && (
                <Button
                  size="xs"
                  variant="red"
                  icon="rotateCcw"
                  aria-disabled={canRework ? undefined : true}
                  title={canRework ? undefined : reworkUnavailable}
                  className={canRework ? undefined : 'opacity-70 cursor-not-allowed'}
                  onClick={() =>
                    canRework ? onRework?.(task) : showToast(reworkUnavailable, 'info')
                  }
                >
                  Request rework
                </Button>
              )}
            </>
          )
        ) : (
          <span className="text-muted font-medium text-[11px]">In manager review</span>
        ))}
      {!busy && task.status === 'done' && (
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
