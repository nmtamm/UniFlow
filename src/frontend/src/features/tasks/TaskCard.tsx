import type { DraggableProvided } from '@hello-pangea/dnd';
import { GripVertical } from 'lucide-react';
import { Avatar, Icon, Tag } from '@/components/ui';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, parseDate, today } from '@/utils/date';
import { formatResourceLabel } from '@/utils/task';
import { openChildOf, type BoardViewer } from './logic';
import type { BoardProject, MoveTask } from './useBoard';
import { TaskStatusActions } from './TaskStatusActions';

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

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
  project: BoardProject;
  viewer: BoardViewer;
  move: MoveTask;
  busy: boolean;
  onOpen: () => void;
  onRework?: (task: Task) => void;
  onDelete?: (task: Task) => void;
  provided?: DraggableProvided;
  isDragging?: boolean;
  /** Marked for a few seconds because the person arrived on the board to see this task. */
  isSpotlit?: boolean;
}

export function TaskCard({
  task,
  allTasks,
  project,
  viewer,
  move,
  busy,
  onOpen,
  onRework,
  onDelete,
  provided,
  isDragging,
  isSpotlit,
}: TaskCardProps) {
  const dragHandle = provided?.dragHandleProps;
  const openChild = openChildOf(task, allTasks);
  const child =
    openChild ??
    allTasks.find(
      (item) =>
        item.projectId === task.projectId &&
        (item.parentId === task.id || item.id === task.childId),
    );
  const assignee = project.members.find((member) => member.id === task.assigneeId);
  const daysDiff = diffDays(today(), task.dueDate);
  const isOverdue = task.status !== 'done' && daysDiff < 0;
  const isToday = task.status !== 'done' && daysDiff === 0;
  const dueLabel = Number.isFinite(daysDiff)
    ? `${shortDate.format(parseDate(task.dueDate))}${daysDiff === 0 ? ' (Today)' : ''}`
    : 'No due date';

  return (
    <article
      ref={provided?.innerRef}
      {...provided?.draggableProps}
      tabIndex={0}
      style={provided?.draggableProps.style}
      aria-label={`${task.title}. Open details`}
      onClick={(e) => {
        // Buttons and links on the card do their own thing.
        if (e.defaultPrevented || (e.target as HTMLElement).closest('button, a')) return;
        onOpen();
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
      className={cn(
        'cursor-pointer',
        isSpotlit && 'task-spotlight',
        'bg-clay-card rounded-[11px] p-2.5 md:p-3 shadow-card-sm border border-border transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card',
        task.parentId && 'border-l-[3px] border-l-red',
        task.isPersonal && 'border-l-[3px] border-l-purple',
        isDragging &&
          'shadow-[0_14px_28px_-4px_rgba(0,0,0,0.22),0_8px_12px_-6px_rgba(0,0,0,0.12)] !cursor-grabbing opacity-[0.96] !border-primary',
      )}
    >
      <div
        {...dragHandle}
        aria-label={dragHandle ? `Drag handle for task ${task.id}` : undefined}
        title={dragHandle ? 'Drag to move card' : undefined}
        className={cn(dragHandle && (isDragging ? 'cursor-grabbing' : 'cursor-grab'))}
      >
        {/* Tier 1: Top - Task ID pill + Project dot + Assignee Avatar */}
        <div className="flex items-center justify-between gap-1.5 mb-2">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {dragHandle && (
              <GripVertical size={15} className="shrink-0 text-muted" aria-hidden="true" />
            )}

            {task.isPersonal ? (
              <Tag tone="purple">Personal</Tag>
            ) : (
              <span className="font-mono text-[10.5px] font-semibold tracking-wide text-ink-secondary bg-surface2 px-1.5 py-0.5 rounded border border-border/80 shrink-0">
                {task.id}
              </span>
            )}

            <span
              className="inline-flex items-center gap-1 text-[10.5px] text-muted font-medium truncate max-w-[110px]"
              title={project.project.name}
            >
              <span
                className={cn(
                  'w-1.5 h-1.5 rounded-full shrink-0 inline-block',
                  PROJECT_DOT_COLORS[project.project.tone] ?? 'bg-purple',
                )}
              />
              <span className="truncate">{project.project.name}</span>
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

        {child && (
          <div className="mb-2">
            {openChild ? (
              <Tag tone="amber">
                <span className="inline-flex items-center gap-1">
                  <Icon name="lock" size={10} className="shrink-0" />
                  <span>Waiting on {child.id}</span>
                </span>
              </Tag>
            ) : (
              <Tag tone="green">
                <span className="inline-flex items-center gap-1">
                  <Icon name="check" size={10} className="shrink-0" />
                  <span>Child {child.id} finished</span>
                </span>
              </Tag>
            )}
          </div>
        )}
      </div>

      {task.resources && task.resources.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap mb-2">
          {task.resources.map((link, idx) => {
            const parsed = formatResourceLabel(link);
            let label = parsed.label;
            if (!parsed.isFile) {
              try {
                const u = new URL(link);
                label = u.hostname + (u.pathname !== '/' && u.pathname.length < 20 ? u.pathname : '');
              } catch {
                label = link.length > 25 ? `${link.slice(0, 22)}...` : link;
              }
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
                <Icon name={parsed.isFile ? 'paperclip' : 'externalLink'} size={9} className="shrink-0" />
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
          title={task.dueDate ? `Due: ${task.dueDate}` : undefined}
        >
          <Icon name="calendar" size={11} className="opacity-70 shrink-0" />
          <span>{dueLabel}</span>
        </div>

        <TaskStatusActions
          onRework={onRework}
          onOpen={onOpen}
          onDelete={onDelete}
          task={task}
          allTasks={allTasks}
          viewer={viewer}
          move={move}
          busy={busy}
        />
      </div>
    </article>
  );
}
