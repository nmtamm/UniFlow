import type { Task } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { TaskCard } from './TaskCard';

export function KanbanColumns({ tasks, allTasks }: { tasks: Task[]; allTasks: Task[] }) {
  return (
    <div className="kanban">
      {TASK_STATUSES.map((status) => {
        const column = tasks.filter((t) => t.status === status);
        const label = TASK_STATUS_LABEL[status];
        return (
          <section key={status} className="kb-col" aria-label={`${label} column`}>
            <div className={`kb-col-head ${status}`}>
              <span>{label}</span>
              <span className="kb-count">{column.length}</span>
            </div>
            <div className="kb-body">
              {column.length === 0 ? (
                <div className="kb-empty">No tasks in {label}</div>
              ) : (
                column.map((task) => <TaskCard key={task.id} task={task} allTasks={allTasks} />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
