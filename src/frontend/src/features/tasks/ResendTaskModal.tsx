import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button, Icon, Select } from '@/components/ui';
import { REASON_LABEL, useInboxActions } from '@/features/notifications';
import { useToast } from '@/hooks/useToast';
import { useProjectScope } from '@/hooks/useProjectScope';
import {
  useMemberLookup,
  useMembers,
  useScopePurposes,
  useScopeSprints,
} from '@/hooks/useWorkspace';
import type { ManagedTask, TaskFeedback } from '@/types';
import { formatLong, today } from '@/utils/date';
import './taskCreation.css';

/** The date an input of type="date" can show: a plain day, offsets and times dropped. */
function asDay(value: string | null): string {
  return value ? value.slice(0, 10) : '';
}

/**
 * Answering a change request by editing the task and sending it back.
 *
 * It is the Create task form, filled in with the task as it stands: the manager is writing the
 * same task again, so the fields, their order and their controls are the ones they already know
 * from creating it. Two things are added, both because this form answers a person rather than a
 * blank page — the member's request stays in view above the fields, and a note to the member
 * closes the thread.
 *
 * Project, task type and parent task are fixed by the task being answered, so they are not
 * offered; resources are left to Task detail, which is the only place that can upload them.
 */
export function ResendTaskModal({
  task,
  feedback,
  user_id,
  onClose,
}: {
  task: ManagedTask;
  feedback: TaskFeedback;
  user_id: number;
  onClose: () => void;
}) {
  const formId = useId();
  const { resend } = useInboxActions(task.projectId);
  const showToast = useToast();

  const { data: members = [] } = useMembers(task.projectId);
  const purposes = useScopePurposes(task.projectId);
  const sprints = useScopeSprints(task.projectId);
  const { projects } = useProjectScope(user_id);
  const projectName =
    projects.find(({ id }) => id === task.projectId)?.name ?? `Project ${task.projectId}`;
  const memberOf = useMemberLookup(task.projectId);
  const from = memberOf(feedback.fromId);

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? '');
  const [assigneeId, setAssigneeId] = useState<number | null>(task.assigneeId);
  const [purposeId, setPurposeId] = useState<number | null>(task.purpose_id);
  const [sprintId, setSprintId] = useState<number | null>(task.sprint_id);
  const [dueDate, setDueDate] = useState(asDay(feedback.proposedDueDate ?? task.dueDate));
  const [note, setNote] = useState('');

  const busy = resend.isPending;
  const error = resend.error;
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  const proposedDay = asDay(feedback.proposedDueDate);
  // Create task refuses a deadline in the past. A task being resent may already carry one, and
  // the manager should not be forced to move it, so only a date they choose is held to today.
  const currentDay = asDay(task.dueDate);
  const earliest = currentDay && currentDay < today() ? currentDay : today();
  const isDateInvalid = Boolean(dueDate && dueDate < earliest);
  const canSubmit = Boolean(title.trim() && assigneeId && dueDate && !isDateInvalid);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !canSubmit || !assigneeId) return;
    resend.mutate(
      {
        feedbackId: feedback.id,
        taskId: task.id,
        title: title.trim(),
        description: description.trim(),
        assigneeId,
        purpose_id: purposeId,
        sprint_id: sprintId,
        dueDate,
        note: note.trim(),
      },
      {
        onSuccess: () => {
          showToast(`Resent "${title.trim()}" to ${from?.name ?? 'the member'}.`, 'success');
          onClose();
        },
      },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      className="task-creation resend-task"
      icon="refresh"
      maxWidth={680}
      title="Update and resend task"
      badge={<span className="task-creation-badge">Answering feedback</span>}
      footer={
        <>
          <Button size="md" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="md"
            variant="dark"
            type="submit"
            form={formId}
            disabled={busy || !canSubmit}
          >
            {busy ? 'Resending…' : 'Update and resend task'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} aria-busy={busy}>
        <section className="resend-request" aria-label="The change this answers">
          <div className="resend-request-head">
            <Avatar member={from} />
            <strong>{from?.name ?? 'A member'}</strong>
            <span className="resend-request-reason" data-reason={feedback.reason}>
              {REASON_LABEL[feedback.reason]}
            </span>
          </div>
          <p className="resend-request-message">{feedback.message}</p>
        </section>

        <fieldset disabled={busy} className="task-creation-fields">
          <div className="task-creation-section">
            <label>
              <span className="field-label">
                Task title<span aria-hidden="true">*</span>
              </span>
              <input
                type="text"
                value={title}
                maxLength={100}
                required
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              <span className="field-label">Description</span>
              <textarea
                value={description}
                rows={3}
                placeholder="What the member should deliver"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          </div>

          <div className="task-creation-section task-creation-grid">
            <label>
              <span className="field-label">Target Project</span>
              <input type="text" readOnly value={projectName} />
            </label>
            <div>
              <span id={`${formId}-assignee-label`} className="field-label">
                Assignee<span aria-hidden="true">*</span>
              </span>
              <Select
                id={`${formId}-assignee`}
                ariaLabelledBy={`${formId}-assignee-label`}
                value={assigneeId ? String(assigneeId) : ''}
                placeholder="Choose a project member"
                required
                onValueChange={(value) => setAssigneeId(Number(value))}
                options={members.map((person) => ({
                  value: String(person.id),
                  label: person.fullName || person.name || `Member #${person.id}`,
                }))}
              />
            </div>
            <div>
              <span id={`${formId}-purpose-label`} className="field-label">
                Purpose
              </span>
              <Select
                id={`${formId}-purpose`}
                ariaLabelledBy={`${formId}-purpose-label`}
                value={String(purposeId ?? 0)}
                onValueChange={(value) => setPurposeId(Number(value) || null)}
                options={[
                  { value: '0', label: 'No purpose' },
                  ...purposes.map((purpose) => ({
                    value: String(purpose.id),
                    label: purpose.description,
                  })),
                ]}
              />
            </div>
            <label>
              <span className="field-label">
                Deadline<span aria-hidden="true">*</span>
              </span>
              <input
                type="date"
                required
                min={earliest}
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                aria-invalid={isDateInvalid ? true : undefined}
                aria-describedby={
                  isDateInvalid
                    ? `${formId}-date-error`
                    : proposedDay
                      ? `${formId}-date-hint`
                      : undefined
                }
              />
              {isDateInvalid ? (
                <p id={`${formId}-date-error`} className="form-error" role="alert">
                  Due date has to be larger than assigned date.
                </p>
              ) : (
                proposedDay && (
                  <p id={`${formId}-date-hint`} className="task-field-hint">
                    {from?.name ?? 'The member'} asked for {formatLong(proposedDay)}
                    {dueDate !== proposedDay && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className="resend-date-reset"
                          onClick={() => setDueDate(proposedDay)}
                        >
                          use that date
                        </button>
                      </>
                    )}
                  </p>
                )
              )}
            </label>
          </div>

          <div className="task-creation-section">
            <span id={`${formId}-sprint-label`} className="field-label">
              Sprint
            </span>
            <Select
              id={`${formId}-sprint`}
              ariaLabelledBy={`${formId}-sprint-label`}
              value={String(sprintId ?? 0)}
              onValueChange={(value) => setSprintId(Number(value) || null)}
              options={[
                { value: '0', label: 'Unsprinted' },
                ...sprints.map((sprint) => ({
                  value: String(sprint.id),
                  label: sprint.name,
                })),
              ]}
            />
          </div>

          <div className="task-creation-section resend-note">
            <label>
              <span className="field-label">Note to member (optional)</span>
              <textarea
                value={note}
                rows={3}
                placeholder="Say what you changed, so the member knows what to expect."
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <p className="resend-note-hint">
              <Icon name="chat" size={13} />
              Sent with the task and kept on this feedback thread.
            </p>
          </div>
        </fieldset>

        {error && (
          <p ref={errorRef} className="form-error task-creation-error" role="alert">
            {error.message}
          </p>
        )}
      </form>
    </Modal>
  );
}
