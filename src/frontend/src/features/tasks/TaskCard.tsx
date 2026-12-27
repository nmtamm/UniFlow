import { useRef } from 'react';
import type { DraggableProvided } from '@hello-pangea/dnd';
import { Avatar, Icon } from '@/components/ui';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, today } from '@/utils/date';
import { day } from './logic';
import type { BoardProject } from './useBoard';

interface TaskCardProps {
  task: Task;
  project: BoardProject;
  showProject: boolean;
  showSprint: boolean;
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
  showSprint,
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
      aria-description={dragForbidden ? 'You cannot move this task.' : undefined}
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
      data-personal={task.isPersonal ? 'true' : undefined}
      className={cn(
        'task-board-card relative h-[120px] min-w-0 shrink-0 cursor-pointer rounded-[14px] shadow-card-sm border border-border bg-clay-card p-3 text-ink',
        'transition-[border-color,box-shadow,scale] duration-150 hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary',
        !isDragging && 'motion-safe:hover:[scale:1.02]',
        isSpotlit && 'task-spotlight',
        dragForbidden && 'select-none',
        isDragging && 'border-primary shadow-card',
      )}
    >
      {task.isPersonal && (
        <>
          <span className="task-personal-watermark" aria-hidden="true">
            <Icon name="user" size={144} strokeWidth={1.4} />
          </span>
          <span className="sr-only">Personal</span>
        </>
      )}
      <div
        {...dragHandle}
        aria-label={dragHandle ? `Drag handle for task ${task.id}` : undefined}
        title={dragHandle ? 'Drag to move card' : undefined}
        className={cn(
          'relative flex h-full flex-col rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary',
          dragHandle && (isDragging ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <div className="flex h-10 shrink-0 items-start justify-between gap-2">
          <h3
            className="min-w-0 line-clamp-2 text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]"
            title={task.title}
          >
            {task.title}
          </h3>
          <Avatar member={assignee} size="md" className="shrink-0" />
        </div>

        {showSprint && task.sprint && (
          <div className="mt-1 truncate text-[13px] font-medium leading-4 text-ink" title={task.sprint}>
            {task.sprint}
          </div>
        )}
        {showProject && (
          <div className="truncate text-xs leading-4 text-ink-secondary" title={project.project.name}>
            {project.project.name}
          </div>
        )}

        {(due || resourceCount > 0 || busy) && (
          <div className="mt-auto flex items-center gap-1 whitespace-nowrap text-xs leading-4 tabular-nums text-ink-secondary">
            {due && (
              <time
                dateTime={task.dueDate.slice(0, 10)}
                title={`Due ${task.dueDate.slice(0, 10)}`}
                className={cn(
                  daysLeft !== null && daysLeft < 0 && 'font-medium text-red',
                  daysLeft === 0 && 'font-medium text-amber-ink',
                )}
              >
                {daysLeft === 0 ? 'Today' : due}
              </time>
            )}
            {busy ? (
              <span className="ms-auto" role="status">
                Saving…
              </span>
            ) : resourceCount > 0 ? (
              <span className="ms-auto truncate" title={`${resourceCount} resources`}>
                {resourceCount} {resourceCount === 1 ? 'resource' : 'resources'}
              </span>
            ) : null}
          </div>
        )}
      </div>
    </article>
  );
}
