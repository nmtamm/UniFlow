import { Button } from '@/components/ui';
import { ExtractedEditPanel, TaskModalFrame, viewFromExtractedTask } from '@/features/tasks';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { useExtractedTaskActions } from './useExtraction';

/**
 * One extraction candidate, on the same surface as any other task.
 *
 * It reads like a board task on purpose: the same header, the same field grid, the same
 * attachment rows, the same edit frame. What differs is what a candidate *is* — it has no
 * board status, so no status change and no feedback thread, and its actions are the two that
 * decide whether it becomes a task at all.
 */
export function ExtractedTaskModal({
  task,
  open,
  onClose,
}: {
  task: ExtractedTask;
  open: boolean;
  onClose: () => void;
}) {
  const { isManager, member } = useRole();
  const { projects } = useProjectScope(member.id);
  const purposes = useScopePurposes(task.projectId);
  const sprints = useScopeSprints(task.projectId);
  const { updateTask, setConfirmed, discardTask } = useExtractedTaskActions();
  const showToast = useToast();

  const view = viewFromExtractedTask(task, { purposes, sprints });
  const projectName = projects.find((project) => project.id === task.projectId)?.name;
  const busy = updateTask.isPending || setConfirmed.isPending || discardTask.isPending;

  const save = async (changes: {
    title: string;
    description: string;
    assigneeId: number | null;
    purpose_id: number | null;
    sprint_id: number | null;
    dueDate: string | null;
    resources: string[];
    files: File[];
  }) => {
    try {
      await updateTask.mutateAsync({ ...changes, id: task.id });
      const uploaded = changes.files.length;
      showToast(
        uploaded > 0
          ? `Saved changes to "${changes.title}" and uploaded ${uploaded} file${uploaded > 1 ? 's' : ''}.`
          : `Saved changes to "${changes.title}".`,
        'success',
      );
      return true;
    } catch {
      showToast('Failed to update task details.', 'warn');
      return false;
    }
  };

  const confirm = () => {
    if (!task.assigneeId) {
      showToast('Please select an assignee before confirming this task.', 'warn');
      return;
    }
    setConfirmed.mutate(task, {
      onSuccess: () => {
        showToast(`Confirmed "${task.title}". It now waits for the assignee to accept.`, 'success');
        onClose();
      },
      onError: (error) => showToast(`Failed to confirm task: ${error.message}`, 'warn'),
    });
  };

  const discard = () =>
    discardTask.mutate(task.id, {
      onSuccess: () => {
        showToast(`Discarded candidate task "${task.title}".`, 'info');
        onClose();
      },
    });

  return (
    <TaskModalFrame
      view={view}
      projectName={projectName}
      open={open}
      onClose={onClose}
      statusLabel={{ label: 'Extracted candidate', tone: 'klein' }}
      plan={
        <ExtractedEditPanel
          task={task}
          canEdit={isManager}
          saving={updateTask.isPending}
          onSave={save}
        />
      }
      aside={
        <section className="manage-feedback" aria-label="Candidate">
          <h3>Not on the board yet</h3>
          <p className="m-0 text-[13px] leading-relaxed text-muted">
            The AI proposed this task from your team's chat. Confirm it to send it to the assignee,
            who can then accept it or ask for a change — the feedback thread and the review appear
            here once it is a task.
          </p>
          {!task.assigneeId && (
            <p className="m-0 mt-2 text-[12.5px] font-semibold text-amber">
              No assignee was named in the chat. Choose one before confirming.
            </p>
          )}
        </section>
      }
      busy={busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {isManager && (
            <>
              <Button
                variant="red"
                size="sm"
                icon="trash"
                disabled={busy}
                aria-label={`Discard ${task.title}`}
                onClick={discard}
              >
                Discard
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon="check"
                aria-label={`Confirm ${task.title}`}
                title={task.assigneeId ? undefined : 'Choose an assignee first'}
                disabled={!task.assigneeId || busy}
                onClick={confirm}
              >
                Confirm
              </Button>
            </>
          )}
        </>
      }
    />
  );
}
