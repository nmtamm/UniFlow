import type { DraggableProvided } from '@hello-pangea/dnd';
import { GripVertical } from 'lucide-react';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task, TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatDue, today } from '@/utils/date';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { useTaskActions } from './useBoard';

const PROJECT_DOT_COLORS: Record<string, string> = {
  klein: 'bg-primary',
  purple: 'bg-purple',
  green: 'bg-green',
  amber: 'bg-amber',
  red: 'bg-red',
};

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

  const daysDiff = diffDays(today(), task.dueDate);
  const isOverdue = task.status !== 'done' && daysDiff < 0;
  const isToday = task.status !== 'done' && daysDiff === 0;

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
        'bg-clay-card rounded-[11px] p-2.5 md:p-3 shadow-card-sm border border-border transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card',
        task.parentId && 'border-l-[3px] border-l-red',
        task.isPersonal && 'border-l-[3px] border-l-purple',
        isDragging &&
          'shadow-[0_14px_28px_-4px_rgba(0,0,0,0.22),0_8px_12px_-6px_rgba(0,0,0,0.12)] !cursor-grabbing opacity-[0.96] !border-primary',
      )}
    >
      {/* Tier 1: Top - Task ID pill + Project dot + Assignee Avatar */}
      <div className="flex items-center justify-between gap-1.5 mb-2">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span
            className="inline-flex items-center justify-center cursor-grab text-muted2 hover:text-ink transition-colors shrink-0"
            title="Drag to move card"
            aria-label={`Drag handle for task ${task.id}`}
          >
            <GripVertical size={13} className="text-muted" />
          </span>

          {task.isPersonal ? (
            <Tag tone="purple">Personal</Tag>
          ) : (
            <span className="font-mono text-[10.5px] font-semibold tracking-wide text-ink-secondary bg-surface2 px-1.5 py-0.5 rounded border border-border/80 shrink-0">
              {task.id}
            </span>
          )}

          <span
            className="inline-flex items-center gap-1 text-[10.5px] text-muted font-medium truncate max-w-[110px]"
            title={project?.name ?? task.projectId}
          >
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0 inline-block',
                project?.tone ? PROJECT_DOT_COLORS[project.tone] ?? 'bg-purple' : 'bg-purple',
              )}
            />
            <span className="truncate">{project?.name ?? task.projectId}</span>
          </span>

          {task.sprint && (
            <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-surface2 text-ink-secondary border border-border/60 shrink-0">
              {task.sprint}
            </span>
          )}
        </div>

        <div className="shrink-0 ml-1">
          <Avatar member={assignee} size="sm" />
        </div>
      </div>

      {/* Tier 2: Middle - Title + 1-line description + dependency tags */}
      <h3 className="font-sans text-[13.5px] font-bold text-ink tracking-[-0.015em] leading-snug mb-1 break-words">
        {task.title}
      </h3>

      {task.description ? (
        <p
          className="font-sans text-[11px] text-ink-secondary/80 font-normal truncate mb-2"
          title={task.description}
        >
          {task.description}
        </p>
      ) : null}

      {task.parentId && (
        <div className="mb-2">
          <Tag tone="red">Rework · Parent {task.parentId}</Tag>
        </div>
      )}

      {task.childId && (
        <div className="mb-2">
          {childPending ? (
            <Tag tone="amber">
              <span className="inline-flex items-center gap-1">
                <Icon name="lock" size={10} className="shrink-0" />
                <span>Waiting on {task.childId}</span>
              </span>
            </Tag>
          ) : (
            <Tag tone="green">
              <span className="inline-flex items-center gap-1">
                <Icon name="check" size={10} className="shrink-0" />
                <span>Child {task.childId} finished</span>
              </span>
            </Tag>
          )}
        </div>
      )}

      {task.resources && task.resources.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap mb-2">
          {task.resources.map((link, idx) => {
            let label = link;
            try {
              const u = new URL(link);
              label = u.hostname + (u.pathname !== '/' && u.pathname.length < 20 ? u.pathname : '');
            } catch {
              label = link.length > 25 ? `${link.slice(0, 22)}...` : link;
            }
            return (
              <a
                key={idx}
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                title={`Resource: ${link}`}
                className="inline-flex items-center gap-1 font-mono text-[10px] text-primary hover:text-primary-hover bg-primary-light/70 hover:bg-primary-light px-1.5 py-0.5 rounded border border-primary-border/60 transition-colors max-w-[180px] truncate"
                onClick={(e) => e.stopPropagation()}
              >
                <Icon name="externalLink" size={9} className="shrink-0" />
                <span className="truncate">{label}</span>
              </a>
            );
          })}
        </div>
      )}

      {/* Tier 3: Bottom - Due date + action buttons */}
      <div className="mt-2 pt-2 border-t border-border/70 flex items-center justify-between gap-1.5 flex-wrap">
        <div
          className={cn(
            'flex items-center gap-1 font-mono text-[10.5px] font-semibold tabular-nums',
            isOverdue && 'text-red font-bold',
            isToday && 'text-amber-ink font-bold',
            !isOverdue && !isToday && 'text-muted',
          )}
          title={`Due: ${task.dueDate}`}
        >
          <Icon name="calendar" size={11} className="opacity-70 shrink-0" />
          <span>{formatDue(task.dueDate)}</span>
        </div>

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
                <Button
                  size="xs"
                  variant="red"
                  icon="rotateCcw"
                  disabled={busy}
                  onClick={rework}
                >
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
      </div>
    </article>
  );
}
