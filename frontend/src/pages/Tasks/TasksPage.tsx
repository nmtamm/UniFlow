import { Topbar } from '@/components/layout';
import { TaskDivisionButton } from '@/features/extraction';
import { AutoOrderSprintButton, NewTaskButton, TaskBoardView } from '@/features/tasks';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';

export function TasksPage() {
  const { isManager, member } = useRole();
  const { label } = useProjectScope();
  return (
    <div className="page">
      <Topbar
        title="Task board"
        subtitle={`${label} / Workflow board`}
        badge={
          isManager
            ? { text: 'Manager view · Full project board', tone: 'klein' }
            : { text: `Member view · ${member.name}'s tasks only`, tone: 'green' }
        }
        actions={
          <>
            {isManager ? (
              <TaskDivisionButton label="AI auto-assign" compact />
            ) : (
              <TaskDivisionButton label="My task feedback" />
            )}
            {isManager && <AutoOrderSprintButton />}
            <NewTaskButton />
          </>
        }
      />
      <TaskBoardView />
    </div>
  );
}
