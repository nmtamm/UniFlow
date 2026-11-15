import type { DraggableProvided } from '@hello-pangea/dnd';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GripVertical } from 'lucide-react';
import { Avatar, Icon, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatDue, today } from '@/utils/date';
import { TaskDetailModal } from './TaskDetailModal';
import { TaskStatusActions } from './TaskStatusActions';
import { useSession } from "@/hooks/useSession";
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
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projects } = useProjectScope(clean_user_id || '');
  const memberOf = useMemberLookup();
  const [, setSearchParams] = useSearchParams();
  const [detailOpen, setDetailOpen] = useState(false);
  const child = task.childId ? allTasks.find((t) => t.id === task.childId) : undefined;
  const childPending = child !== undefined && child.status !== 'done';
  const project = projects.find((p) => p.id === task.projectId);
  const assignee = memberOf(task.assigneeId);

  const daysDiff = diffDays(today(), task.dueDate);
  const isOverdue = task.status !== 'done' && daysDiff < 0;
  const isToday = task.status !== 'done' && daysDiff === 0;

  const openTaskInfo = () => {
    if (task.status === 'pending') {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('taskId', task.id);
        return next;
      });
    } else {
      setDetailOpen(true);
    }
  };

  return (
    <>
      <article
        ref={provided?.innerRef}
        {...provided?.draggableProps}
        {...provided?.dragHandleProps}
        style={provided?.draggableProps.style}
        aria-label={`${task.title}. Open details`}
        onClick={(e) => {
          // Buttons and links on the card do their own thing.
          if ((e.target as HTMLElement).closest('button, a')) return;
          openTaskInfo();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) openTaskInfo();
        }}
        className={cn(
          'cursor-pointer',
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
                  project?.tone ? (PROJECT_DOT_COLORS[project.tone] ?? 'bg-purple') : 'bg-purple',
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
                label =
                  u.hostname + (u.pathname !== '/' && u.pathname.length < 20 ? u.pathname : '');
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

          {task.status === 'pending' ? (
            <span className="text-[11px] font-semibold text-amber flex items-center gap-1">
              <Icon name="clock" size={12} />
              Waiting for acceptance
            </span>
          ) : (
            <TaskStatusActions task={task} childPending={childPending} />
          )}
        </div>
      </article>
      {/* Outside the card so clicks in the dialog don't bubble to the card and reopen it */}
      {detailOpen && (
        <TaskDetailModal task={task} allTasks={allTasks} onClose={() => setDetailOpen(false)} />
      )}
    </>
  );
}
