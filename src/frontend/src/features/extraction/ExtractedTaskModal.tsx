import { useState } from 'react';
import { Button } from '@/components/ui';
import { ExtractedEditPanel, TaskModalFrame, viewFromExtractedTask } from '@/features/tasks';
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
  const memberOf = useMemberLookup(task.projectId);
  // Which decision is waiting on an answer. The board hides a task's dialog while its
  // confirmation is up rather than stacking two dialogs, and so does this.
  const [pending, setPending] = useState<CandidateDecision | null>(null);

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
      open={open && !pending}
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
