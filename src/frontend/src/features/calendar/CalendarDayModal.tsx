import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Avatar, Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE, taskBoardSpotlightHref } from '@/utils/task';
import { dayKey, formatDue, formatLong, formatShort, today } from '@/utils/date';
import { useSession } from "@/hooks/useSession";

interface CalendarDayModalProps {
  date: string;
  tasks: Task[];
  onClose: () => void;
}

/** Read-only list of the tasks due on one day. */
export function CalendarDayModal({ date, tasks, onClose }: CalendarDayModalProps) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { label, projects } = useProjectScope(user_id);
  const memberOf = useMemberLookup();
  const navigate = useNavigate();
  const open = tasks.filter((t) => t.status !== 'done').length;

  return (
    <Modal
      open
      onClose={onClose}
      icon="calendar"
      maxWidth={640}
      title={`${formatLong(date)}${date === today() ? ' (Today)' : ''}`}
      badge={<Tag tone="klein">{label}</Tag>}
      subtitle={
        tasks.length === 1
          ? `1 task due — ${open === 1 ? 'still open' : 'done'}`
          : `${tasks.length} tasks due — ${open} still open`
      }
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="dark"
            onClick={() => {
              onClose();
              navigate(
                taskBoardSpotlightHref(
                  tasks.map((task) => task.id),
                  'calendar',
                ),
              );
            }}
          >
            Open task board
          </Button>
        </>
      }
    >
      {tasks.length === 0 && (
        <EmptyState title={`No tasks scheduled on ${formatShort(date)}`}>
          Open the task board to view and manage tasks for this sprint.
        </EmptyState>
      )}
      {tasks.map((task) => {
        const isOngoing = task.status === 'on-going';
        const assignee = memberOf(task.assigneeId);
        const projectName = projects.find((p) => p.id === task.projectId)?.name ?? task.projectId;
        return (
          <div key={task.id} className={cn('day-task', isOngoing && 'ongoing')}>
            <div className="row-between">
              <div className="row" style={{ gap: 6 }}>
                <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
                <span className="mono text-muted" style={{ fontSize: 11, fontWeight: 600 }}>
                  {task.isPersonal ? 'Personal' : task.id}
                </span>
                <span className="text-muted text-sm">{projectName}</span>
                {task.sprint && <span className="text-muted text-sm">• {task.sprint}</span>}
              </div>
              <span className="text-muted text-sm" style={{ fontWeight: 600 }}>
                Due {formatDue(dayKey(task.dueDate))}
              </span>
            </div>
            <div className="day-task-title">{task.title}</div>
            <div className="day-task-desc">{task.description}</div>
            <div className="row-between" style={{ paddingTop: 4 }}>
              <div className="row">
                <Avatar member={assignee} />
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    {assignee?.name ?? 'Unassigned'}
                  </div>
                  <div className="text-muted" style={{ fontSize: 10.5 }}>
                    {projectName}
                  </div>
                </div>
              </div>
              <span className="text-muted" style={{ fontSize: 11, fontWeight: 500 }}>
                View-only inspection
              </span>
            </div>
          </div>
        );
      })}
    </Modal>
  );
}
