import { Modal } from '@/components/modals';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatLong, today } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { TaskStatusActions } from './TaskStatusActions';
import { useSession } from "@/hooks/useSession";
function relativeDue(task: Task): string {
  if (task.status === 'done') return 'Completed';
  const days = diffDays(today(), task.dueDate);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

/** Opened by clicking a card on the task board: everything about one task in one place. */
export function TaskDetailModal({
  task,
  allTasks,
  onClose,
}: {
  task: Task;
  allTasks: Task[];
  onClose: () => void;
}) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projects } = useProjectScope(clean_user_id || '');
  const memberOf = useMemberLookup();
  const project = projects.find((p) => p.id === task.projectId);
  const assignee = memberOf(task.assigneeId);
  const parent = task.parentId ? allTasks.find((t) => t.id === task.parentId) : undefined;
  const child = task.childId ? allTasks.find((t) => t.id === task.childId) : undefined;
  const childPending = child !== undefined && child.status !== 'done';
  const days = diffDays(today(), task.dueDate);
  const urgent = task.status !== 'done' && days <= 1;

  return (
    <Modal
      open
      onClose={onClose}
      icon="fileText"
      maxWidth={600}
      title={task.title}
      subtitle={
        task.isPersonal ? 'Personal task' : `${task.id} in ${project?.name ?? task.projectId}`
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <TaskStatusActions task={task} childPending={childPending} />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">
          <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
          {task.isPersonal && <Tag tone="purple">Personal</Tag>}
          {task.sprint && <Tag tone="ghost">{task.sprint}</Tag>}
          {task.parentId && <Tag tone="red">Rework</Tag>}
        </div>

        {task.description && (
          <p className="m-0 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line break-words">
            {task.description}
          </p>
        )}

        <div
          className={cn(
            'flex items-center gap-3 rounded-xl border px-3.5 py-3',
            urgent
              ? 'bg-red-light border-red-border text-red'
              : 'bg-clay-surface border-border text-primary',
          )}
        >
          <Icon name="calendar" size={18} />
          <div className="flex flex-col">
            <span className="text-[15px] font-bold text-ink">{formatLong(task.dueDate)}</span>
            <span className={cn('text-[12.5px] font-semibold', urgent ? 'text-red' : 'text-muted')}>
              {relativeDue(task)}
            </span>
          </div>
        </div>

        <dl className="m-0 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
          <div>
            <dt className="text-[12px] font-semibold text-muted">Assignee</dt>
            <dd className="m-0 mt-1 flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
              <Avatar member={assignee} />
              {assignee?.name ?? 'Unassigned'}
            </dd>
          </div>
          {!task.isPersonal && (
            <div>
              <dt className="text-[12px] font-semibold text-muted">Purpose</dt>
              <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink">{task.purpose}</dd>
            </div>
          )}
          {parent && (
            <div>
              <dt className="text-[12px] font-semibold text-muted">Rework of</dt>
              <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink">
                {parent.id}: {parent.title}
              </dd>
            </div>
          )}
          {child && (
            <div>
              <dt className="text-[12px] font-semibold text-muted">Rework task</dt>
              <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink">
                {child.id}: {childPending ? 'still open' : 'finished'}
              </dd>
            </div>
          )}
        </dl>

        {task.resources && task.resources.length > 0 && (
          <div>
            <h3 className="m-0 mb-2 text-[13px] font-bold text-ink">Links</h3>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {task.resources.map((url) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 break-all text-[13px] text-primary hover:underline"
                  >
                    <Icon name="externalLink" size={12} className="shrink-0" />
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
