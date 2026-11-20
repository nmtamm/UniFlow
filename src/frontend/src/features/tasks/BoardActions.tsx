import { useState } from 'react';
import { Button } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { personalTaskEnabled, sprintProposalEnabled } from '@/services/api/tasks';
import type { Task, Member } from '@/types';
import { NewTaskModal } from './NewTaskModal';
import { SprintProposalModal } from './SprintProposalModal';
import type { BoardProject } from './useBoard';

export function AutoOrderSprintButton({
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
  const showToast = useToast();
  const reason = sprintProposalEnabled()
    ? undefined
    : 'Automatic sprint assignment is currently unavailable.';
  const title = projects.some(({ sprints }) => sprints.length > 0)
    ? 'Assign new tasks to sprint'
    : 'Auto-order into sprint';
  return (
    <>
      <Button
        variant="ghost"
        icon="layers"
        disabled={loading}
        aria-disabled={reason ? true : undefined}
        title={reason}
        className={reason ? 'opacity-70 cursor-not-allowed' : undefined}
        onClick={() => (reason ? showToast(reason, 'info') : setOpen(true))}
      >
        {title}
      </Button>
      {open && projects.length > 0 && (
        <SprintProposalModal
          title={title}
          projects={projects}
          isAll={isAll}
          tasks={tasks}
          memberId={memberId}
          onClose={() => setOpen(false)}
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
  const showToast = useToast();
  const personalEnabled = personalTaskEnabled();
  const reason =
    isManager || (personalEnabled && projects.length)
      ? undefined
      : 'Personal task creation is currently unavailable.';
  return (
    <>
      <Button
        variant="primary"
        icon="plus"
        disabled={loading}
        aria-disabled={reason ? true : undefined}
        title={reason}
        className={reason ? 'opacity-70 cursor-not-allowed' : undefined}
        onClick={() => (reason ? showToast(reason, 'info') : setOpen(true))}
      >
        {isManager ? 'New project task' : 'New personal task'}
      </Button>
      {open && projects.length > 0 && (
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
