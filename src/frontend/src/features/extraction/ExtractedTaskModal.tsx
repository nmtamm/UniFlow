import { useState } from 'react';
import { Button } from '@/components/ui';
import {
  ExtractedCandidatePanel,
  ExtractedTaskEditModal,
  TaskModalFrame,
  viewFromExtractedTask,
  type ExtractedTaskChanges,
} from '@/features/tasks';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { CandidateConfirmModal, type CandidateDecision } from './CandidateConfirmModal';
import { useExtractedTaskActions } from './useExtraction';

/**
 * One extraction candidate, on the same surface as any other task.
 *
 * It reads like a board task on purpose: the same header, the same field grid, the same
 * attachment rows, the same edit frame. What differs is what a candidate *is* — it has no
 * board status, so no status change and no feedback thread, and its actions are the two that
 * decide whether it becomes a task at all. Edit opens the task form itself — the same one a
 * task is written in — rather than a second, smaller set of fields inside this dialog.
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
  const memberOf = useMemberLookup(task.projectId);
  // Which decision is waiting on an answer. The board hides a task's dialog while its
  // confirmation is up rather than stacking two dialogs, and so does this.
  const [pending, setPending] = useState<CandidateDecision | null>(null);
  // Editing happens in the task form, which replaces this dialog while it is open rather
  // than stacking on top of it — the same rule the confirmation above follows.
  const [editing, setEditing] = useState(false);

  const view = viewFromExtractedTask(task, { purposes, sprints });
  const projectName = projects.find((project) => project.id === task.projectId)?.name;
  const busy = updateTask.isPending || setConfirmed.isPending || discardTask.isPending;

  const save = async (changes: ExtractedTaskChanges) => {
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

  const askConfirm = () => {
    if (!task.assigneeId) {
      showToast('Please select an assignee before confirming this task.', 'warn');
      return;
    }
    setPending('confirm');
  };

  const confirm = () =>
    setConfirmed.mutate(task, {
      onSuccess: () => {
        setPending(null);
        showToast(`Confirmed "${task.title}". It now waits for the assignee to accept.`, 'success');
        onClose();
      },
      onError: (error) => {
        setPending(null);
        showToast(`Failed to confirm task: ${error.message}`, 'warn');
      },
    });

  const discard = () =>
    discardTask.mutate(task.id, {
      onSuccess: () => {
        setPending(null);
        showToast(`Discarded candidate task "${task.title}".`, 'info');
        onClose();
      },
      onError: (error) => {
        setPending(null);
        showToast(`Failed to discard task: ${error.message}`, 'warn');
      },
    });

  const assignee = memberOf(task.assigneeId);

  const frame = (
    <TaskModalFrame
      view={view}
      projectName={projectName}
      open={open && !pending && !editing}
      onClose={onClose}
      statusLabel={{ label: 'Extracted candidate', tone: 'klein' }}
      // One column, so the same width as the form that edits it rather than the board
      // dialog's two-column width with nothing in the second column.
      width={680}
      plan={
        <ExtractedCandidatePanel task={task} canEdit={isManager} onEdit={() => setEditing(true)} />
      }
      busy={busy}
      footer={
        // Laid out like a board task's dialog: the header's X and Escape close this, so the
        // left slot holds the destructive choice — here discarding the candidate — and the
        // one that moves it forward sits on the right. A viewer who can do neither gets no
        // footer rather than an empty bar.
        isManager ? (
          <>
            {/*
              The Close button this slot used to hold, kept for the same reason as the board
              dialog's: the header's X and Escape already close this, and Discard reads as
              the left-hand choice opposite Confirm.

              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
            */}
            <Button
              variant="red"
              size="sm"
              icon="trash"
              disabled={busy}
              aria-label={`Discard ${task.title}`}
              onClick={() => setPending('discard')}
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
              onClick={askConfirm}
            >
              Confirm
            </Button>
          </>
        ) : undefined
      }
    />
  );

  return (
    <>
      {frame}
      {editing && (
        <ExtractedTaskEditModal
          task={task}
          projectName={projectName}
          canEdit={isManager}
          saving={updateTask.isPending}
          onClose={() => setEditing(false)}
          onSave={save}
        />
      )}
      {pending && (
        <CandidateConfirmModal
          decision={pending}
          title={task.title}
          candidateId={task.id}
          projectName={projectName}
          dueDate={task.dueDate}
          sprint={view.sprint}
          assigneeName={assignee?.fullName || assignee?.name || null}
          attachments={task.resources?.length ?? 0}
          busy={busy}
          onConfirm={pending === 'discard' ? discard : confirm}
          onClose={() => {
            if (!busy) setPending(null);
          }}
        />
      )}
    </>
  );
}
