import { useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { personalTaskEnabled } from '@/services/api/tasks';
import type { Task, Member } from '@/types';
import { NewTaskModal } from './NewTaskModal';
import { SprintManagementModal } from './SprintManagementModal';
import type { BoardProject } from './useBoard';

export function SprintManagementButton({
  projects,
  isAll,
  tasks,
  memberId,
  loading,
}: {
  projects: BoardProject[];
  isAll: boolean;
  tasks: Task[];
  memberId: number;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = projects.some(({ sprints }) => sprints.length > 0)
    ? 'Assign new tasks to sprint'
    : 'Auto-order into sprint';
  return (
    <>
      <Button
        ref={trigger}
        variant="ghost"
        icon="layers"
        disabled={loading}
        onClick={() => setOpen(true)}
      >
        {title}
      </Button>
      {open && projects.length > 0 && (
        <SprintManagementModal
          title={title}
          projects={projects}
          isAll={isAll}
          tasks={tasks}
          memberId={memberId}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </>
  );
}

export function NewTaskButton({
  projects,
  isAll,
  isManager,
  member,
  tasks,
  loading,
}: {
  projects: BoardProject[];
  isAll: boolean;
  isManager: boolean;
  member: Member;
  tasks: Task[];
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const personalEnabled = personalTaskEnabled();
  return (
    <>
      <Button
        variant="primary"
        icon="plus"
        iconSize={16}
        disabled={loading}
        onClick={() => setOpen(true)}
      >
        Create task
      </Button>
      {open && (
        <NewTaskModal
          projects={projects}
          isAll={isAll}
          isManager={isManager}
          personalEnabled={personalEnabled}
          member={member}
          tasks={tasks}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
