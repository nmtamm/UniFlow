import { useState } from 'react';
import { Button } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { NewTaskModal } from './NewTaskModal';
import { useSprintState, useTaskActions } from './useBoard';

/** Manager only: first run creates sprints, later runs only place new tasks. */
export function AutoOrderSprintButton() {
  const { data: sprintState } = useSprintState();
  const { autoOrderSprints } = useTaskActions();
  const showToast = useToast();
  const initialized = sprintState?.initialized ?? false;

  const run = () =>
    autoOrderSprints.mutate(undefined, {
      onSuccess: (result) => {
        if (result.mode === 'initial') {
          showToast(
            'Initial sprint creation complete! All project tasks organized into Sprint 1 & Sprint 2.',
            'success',
          );
        } else if (result.mode === 'incremental') {
          showToast(
            `Assigned ${result.assignedCount} newly added task(s) to ${result.sprint} without reordering existing sprint tasks.`,
            'success',
          );
        } else {
          showToast(
            'All project tasks already have a sprint. Add a new project task first.',
            'info',
          );
        }
      },
    });

  return (
    <Button
      variant="ghost"
      icon="layers"
      onClick={run}
      disabled={autoOrderSprints.isPending}
      title="First run creates sprints; later runs only assign new tasks"
    >
      {initialized ? 'Assign new tasks to sprint' : 'Auto-order into sprint'}
    </Button>
  );
}

export function NewTaskButton() {
  const { isManager } = useRole();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" icon="plus" onClick={() => setOpen(true)}>
        {isManager ? 'New project task' : 'New personal task'}
      </Button>
      {open && <NewTaskModal onClose={() => setOpen(false)} />}
    </>
  );
}
