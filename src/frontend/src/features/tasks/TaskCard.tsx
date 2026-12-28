import { useRef } from 'react';
import type { DraggableProvided } from '@hello-pangea/dnd';
import { Avatar, Icon, Tag } from '@/components/ui';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, today } from '@/utils/date';
import { day } from './logic';
import type { BoardProject } from './useBoard';

interface TaskCardProps {
  task: Task;
  project: BoardProject;
  showProject: boolean;
  busy: boolean;
  onOpen: () => void;
  provided?: DraggableProvided;
  isDragging?: boolean;
  dragForbidden?: boolean;
  /** Marked for a few seconds because the person arrived on the board to see this task. */
  isSpotlit?: boolean;
}

export function TaskCard({
  task,
  project,
  showProject,
  busy,
  onOpen,
  provided,
  isDragging,
  dragForbidden,
  isSpotlit,
}: TaskCardProps) {
  const dragHandle = provided?.dragHandleProps;
  const blockedStart = useRef<{ id: number; x: number; y: number; time: number } | null>(null);
  const blockedAttempt = useRef(false);
  const assignee = project.members.find((member) => member.id === task.assigneeId);
  const due = day(task.dueDate);
  const daysLeft = due && task.status !== 'done' ? diffDays(today(), task.dueDate) : null;
  const taskType = task.isPersonal ? 'Personal' : task.parentId != null ? 'Rework' : 'Official';
  const resourceCount = task.resources?.length ?? 0;

  return (
    <article
      ref={provided?.innerRef}
      {...provided?.draggableProps}
      tabIndex={0}
      style={provided?.draggableProps.style}
      onPointerDown={(e) => {
        if (!dragForbidden || e.button !== 0 || !e.isPrimary) return;
        blockedAttempt.current = false;
        blockedStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: Date.now() };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const start = blockedStart.current;
        if (!start || start.id !== e.pointerId || blockedAttempt.current) return;
        if (e.pointerType === 'touch' && Date.now() - start.time < 150) return;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
        blockedAttempt.current = true;
        const frames = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? [{ outline: '2px solid #ef4444' }, { outline: '2px solid #ef4444' }]
        : [{ translate: '0' }, { translate: '-5px' }, { translate: '5px' }, { translate: '-3px' }, { translate: '3px' }, { translate: '0' }];
        e.currentTarget.animate?.(frames, { duration: 400, easing: 'ease-in-out' });
      }}
      onPointerUp={() => { blockedStart.current = null; }}
      onPointerCancel={() => { blockedStart.current = null; blockedAttempt.current = false; }}
      aria-description={[
        `${taskType} task.`,
        dragForbidden ? 'You cannot move this task.' : '',
      ].filter(Boolean).join(' ') || undefined}
      title={dragForbidden ? 'You cannot move this task. Click to open details.' : undefined}
      aria-label={`${task.title}. Open details`}
      onClick={(e) => {
        if (blockedAttempt.current) { blockedAttempt.current = false; return; }
        if (!e.defaultPrevented) onOpen();
      }}
      onKeyDown={(e) => {
        if (
          e.key === 'Enter' &&
          (e.target === e.currentTarget ||
            (e.target as HTMLElement).hasAttribute('data-rfd-drag-handle-draggable-id'))
        ) {
          onOpen();
        }
      }}
      data-task-type={taskType}
      className={cn(
        'task-board-card relative min-w-0 shrink-0 cursor-pointer rounded-[14px] shadow-card-sm border border-border bg-clay-card p-3 text-ink',
        showProject ? 'h-[136px]' : 'h-[120px]',
        'transition-[border-color,box-shadow,scale] duration-150 hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary',
        !isDragging && 'motion-safe:hover:[scale:1.02]',
        isSpotlit && 'task-spotlight',
        dragForbidden && 'select-none',
        isDragging && 'border-primary shadow-card',
      )}
    >
      <div
        {...dragHandle}
        aria-label={dragHandle ? `Drag handle for task ${task.id}` : undefined}
        title={dragHandle ? 'Drag to move card' : undefined}
        className={cn(
          'relative flex h-full flex-col rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary',
          dragHandle && (isDragging ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {due && (
              <time
                dateTime={task.dueDate.slice(0, 10)}
                title={`Due ${task.dueDate.slice(0, 10)}`}
                className={cn(
                  'mb-1 block text-xs leading-4 tabular-nums',
                  daysLeft !== null && daysLeft < 0
                    ? 'font-medium text-red'
                    : daysLeft === 0
                      ? 'font-medium text-amber-ink'
                      : 'text-ink-secondary',
                )}
              >
                {daysLeft === 0 ? 'Today' : due}
              </time>
            )}
            <h3
              className="line-clamp-2 text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]"
              title={task.title}
            >
              {task.title}
            </h3>
          </div>
          <Avatar member={assignee} size="md" className="shrink-0" />
        </div>

        {showProject && (
          <div className="mt-1 truncate text-xs leading-4 text-ink-secondary" title={project.project.name}>
            {project.project.name}
          </div>
        )}

        <div className="mt-auto flex items-center justify-between gap-1 text-xs leading-4 text-ink-secondary">
          <Tag tone={taskType === 'Rework' ? 'klein' : 'ghost'}>{taskType}</Tag>
          {busy ? (
            <span role="status">Saving…</span>
          ) : (
            <span
              className="inline-flex items-center gap-1 tabular-nums"
              title={`${resourceCount} ${resourceCount === 1 ? 'resource' : 'resources'}`}
            >
              <Icon name="paperclip" size={13} />
              {resourceCount}
              <span className="sr-only">{resourceCount === 1 ? ' resource' : ' resources'}</span>
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
