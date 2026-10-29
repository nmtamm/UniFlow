import { Avatar, Button, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task, TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { formatDue } from '@/utils/date';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { useTaskActions } from './useBoard';

interface TaskCardProps {
  task: Task;
  allTasks: Task[];
}

export function TaskCard({ task, allTasks }: TaskCardProps) {
  const { isManager } = useRole();
  const { projects } = useProjectScope();
  const memberOf = useMemberLookup();
  const showToast = useToast();
  const { move, requestRework } = useTaskActions();
  const child = task.childId ? allTasks.find((t) => t.id === task.childId) : undefined;
  const childPending = child !== undefined && child.status !== 'done';
  const project = projects.find((p) => p.id === task.projectId);
  const assignee = memberOf(task.assigneeId);

  const moveTo = (status: TaskStatus) =>
    move.mutate(
      { taskId: task.id, status },
      {
        onSuccess: ({ finishedParent }) =>
          finishedParent
            ? showToast(
                `Child task ${task.id} finished! Parent task ${finishedParent.id} ("${finishedParent.title}") automatically moved to Done.`,
                'success',
              )
            : showToast(`Moved "${task.title}" to ${TASK_STATUS_LABEL[status]}.`, 'info'),
      },
    );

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
    <article className={cn('kb-card', task.parentId && 'rework', task.isPersonal && 'personal')}>
      <div className="kb-card-top">
        {task.isPersonal ? (
          <Tag tone="purple">Personal</Tag>
        ) : (
          <span className="kb-card-id">{task.id}</span>
        )}
        <span style={{ color: task.sprint ? 'var(--ink-secondary)' : 'var(--muted2)' }}>
          {task.sprint ?? 'Unsprinted'}
        </span>
      </div>
      {task.parentId && (
        <div className="kb-relation">
          <Tag tone="red">Rework · Parent {task.parentId}</Tag>
        </div>
      )}
      {task.childId && (
        <div className="kb-relation">
          {childPending ? (
            <Tag tone="amber">Waiting on {task.childId}</Tag>
          ) : (
            <Tag tone="green">Child {task.childId} finished ✓</Tag>
          )}
        </div>
      )}
      <h3 className="kb-card-title">{task.title}</h3>
      <p className="kb-card-desc">{task.description}</p>
      <div className="kb-meta">
        <span>{formatDue(task.dueDate)}</span>
        <Tag tone="purple">{project?.name ?? task.projectId}</Tag>
        <Avatar member={assignee} />
      </div>
      <div className="kb-actions">
        {task.status === 'todo' && (
          <Button size="xs" variant="primary" disabled={busy} onClick={() => moveTo('in_progress')}>
            Start task
          </Button>
        )}
        {task.status === 'in_progress' && (
          <Button size="xs" variant="amber" disabled={busy} onClick={() => moveTo('in_review')}>
            Send to review
          </Button>
        )}
        {task.status === 'in_review' &&
          (childPending ? (
            <span style={{ color: 'var(--amber)' }}>Resolving rework ({task.childId})</span>
          ) : isManager ? (
            <>
              <Button size="xs" variant="green" disabled={busy} onClick={() => moveTo('done')}>
                ✓ Approve
              </Button>
              <Button size="xs" variant="red" disabled={busy} onClick={rework}>
                Request rework
              </Button>
            </>
          ) : (
            <span className="text-muted" style={{ fontWeight: 500 }}>
              In manager review
            </span>
          ))}
        {task.status === 'done' && <Tag tone="green">✓ Done</Tag>}
      </div>
    </article>
  );
}
