import type { DraggableProvided } from '@hello-pangea/dnd';
import { GripVertical } from 'lucide-react';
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
  provided?: DraggableProvided;
  isDragging?: boolean;
}

export function TaskCard({ task, allTasks, provided, isDragging }: TaskCardProps) {
  const { isManager } = useRole();
  const { projects } = useProjectScope();
  const memberOf = useMemberLookup();
  const showToast = useToast();
  const { move, requestRework } = useTaskActions();
  const child = task.childId ? allTasks.find((t) => t.id === task.childId) : undefined;
  const childPending = child !== undefined && child.status !== 'done';
  const project = projects.find((p) => p.id === task.projectId);
  const assignee = memberOf(task.assigneeId);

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
    <article
      ref={provided?.innerRef}
      {...provided?.draggableProps}
      {...provided?.dragHandleProps}
      style={provided?.draggableProps.style}
      className={cn(
        'bg-clay-card rounded-[11px] p-3 shadow-card-sm border border-border transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card',
        task.parentId && 'border-l-[3px] border-l-red',
        task.isPersonal && 'border-l-[3px] border-l-purple',
        isDragging &&
          'shadow-[0_14px_28px_-4px_rgba(0,0,0,0.22),0_8px_12px_-6px_rgba(0,0,0,0.12)] !cursor-grabbing opacity-[0.96] !border-primary',
      )}
    >
      <div className="flex items-center justify-between gap-1.5 mb-1.5 flex-wrap text-[11px]">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex items-center justify-center cursor-grab text-muted2 hover:text-ink transition-colors"
            title="Drag to move card"
            aria-label={`Drag handle for task ${task.id}`}
          >
            <GripVertical size={13} className="text-muted" />
          </span>
          {task.isPersonal ? (
            <Tag tone="purple">Personal</Tag>
          ) : (
            <span className="font-mono font-semibold text-muted">{task.id}</span>
          )}
        </div>
        <span style={{ color: task.sprint ? 'var(--ink-secondary)' : 'var(--muted2)' }}>
          {task.sprint ?? 'Unsprinted'}
        </span>
      </div>
      {task.parentId && (
        <div className="mb-1.5">
          <Tag tone="red">Rework · Parent {task.parentId}</Tag>
        </div>
      )}
      {task.childId && (
        <div className="mb-1.5">
          {childPending ? (
            <Tag tone="amber">Waiting on {task.childId}</Tag>
          ) : (
            <Tag tone="green">Child {task.childId} finished ✓</Tag>
          )}
        </div>
      )}
      <h3 className="text-[13px] font-semibold text-ink leading-snug mb-1">{task.title}</h3>
      <p className="text-[11.5px] text-muted leading-relaxed mb-2 line-clamp-3">
        {task.description}
      </p>
      <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted font-medium">
        <span>{formatDue(task.dueDate)}</span>
        <Tag tone="purple">{project?.name ?? task.projectId}</Tag>
        <div className="ml-auto">
          <Avatar member={assignee} />
        </div>
      </div>
      <div className="mt-2.5 pt-2 border-t border-border2 flex items-center justify-between gap-1.5 flex-wrap text-[11px] font-semibold">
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
            <span className="text-muted font-medium">In manager review</span>
          ))}
        {task.status === 'done' && <Tag tone="green">✓ Done</Tag>}
      </div>
    </article>
  );
}
