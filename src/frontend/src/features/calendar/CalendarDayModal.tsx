import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Avatar, Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { formatDue, formatLong, formatShort, today } from '@/utils/date';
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
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { label, projects } = useProjectScope(clean_user_id || '');
  const memberOf = useMemberLookup();
  const navigate = useNavigate();
  const ongoing = tasks.filter((t) => t.status === 'in_progress').length;

  return (
    <Modal
      open
      onClose={onClose}
      icon="calendar"
      maxWidth={640}
      title={`${formatLong(date)}${date === today() ? ' (Today)' : ''}`}
      badge={<Tag tone="klein">{label}</Tag>}
      subtitle={`${tasks.length} scheduled task(s) — ${ongoing} in progress, ${tasks.length - ongoing} to do`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="dark"
            onClick={() => {
              onClose();
              navigate('/tasks');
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
        const isOngoing = task.status === 'in_progress';
        const assignee = memberOf(task.assigneeId);
        const projectName = projects.find((p) => p.id === task.projectId)?.name ?? task.projectId;
        return (
          <div key={task.id} className={cn('day-task', isOngoing && 'ongoing')}>
            <div className="row-between">
              <div className="row" style={{ gap: 6 }}>
                <Tag tone={isOngoing ? 'klein' : 'amber'}>
                  {isOngoing ? 'In progress' : 'To do'}
                </Tag>
                <span className="mono text-muted" style={{ fontSize: 11, fontWeight: 600 }}>
                  {task.isPersonal ? 'Personal' : task.id}
                </span>
                <span className="text-muted text-sm">{projectName}</span>
                {task.sprint && <span className="text-muted text-sm">• {task.sprint}</span>}
              </div>
              <span className="text-muted text-sm" style={{ fontWeight: 600 }}>
                Due {formatDue(task.dueDate)}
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
