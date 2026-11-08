import { Topbar } from '@/components/layout';
import { AutoOrderSprintButton, NewTaskButton, TaskBoardView } from '@/features/tasks';
import { useRole } from '@/hooks/useRole';

export function TasksPage() {
  const { isManager } = useRole();
  return (
    <div className="page">
      <Topbar
        title="Task board"
        actions={
          <>
            {isManager && <AutoOrderSprintButton />}
            <NewTaskButton />
          </>
        }
      />
      <TaskBoardView />
    </div>
  );
}
