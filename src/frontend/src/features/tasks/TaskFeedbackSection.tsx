import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { Avatar, Button, DateInput, Icon, type IconName, Tag } from '@/components/ui';
import { FEEDBACK_STATUS, REASON_LABEL, useInboxActions } from '@/features/notifications';
import { useToast } from '@/hooks/useToast';
import {
  useMembers,
  useMemberLookup,
  useScopePurposes,
  useScopeSprints,
} from '@/hooks/useWorkspace';
import { taskApiError } from '@/services/api/tasks';
import type { FeedbackReason, ManagedTask, TaskFeedback } from '@/types';
import { cn } from '@/utils/cn';
import { formatLong, formatShort } from '@/utils/date';
import { CollapsibleCard } from './editPanelParts';

/**
 * A task's feedback thread, and the actions that answer it.
 *
 * This belongs to the task, not to the notification that linked to it: the same thread shows
 * on the board's task modal, on a candidate promoted to `pending-accept`, and on the manage
 * page a notification opens. It used to live in the notifications feature, which forced the
 * task feature to import across a boundary for its own content.
 *
 * What the thread offers follows the task's status, not where it was opened from. While a
 * task is `pending-accept` the assignee can accept it or ask for a change, and the manager
 * answers by rejecting the feedback or editing the task and resending it. Once the task is
 * on the board there is nothing to resend, so the manager replies instead.
 */
export function TaskFeedbackSection({
  task,
  feedback,
  isManager,
  user_id,
  unavailable,
  focusFeedbackId,
  defaultCollapsed = false,
  onClose,
}: {
  task: ManagedTask;
  feedback: TaskFeedback[];
  isManager: boolean;
  user_id: number;
  unavailable?: boolean;
  focusFeedbackId?: number | null;
  defaultCollapsed?: boolean;
  onClose?: () => void;
}) {
  const isAssignee = task.assigneeId === user_id;
  const myFeedback = feedback.filter((item) => item.fromId === user_id);
  const orderedFeedback = [...(isManager ? feedback : myFeedback)].sort((a, b) => b.id - a.id);
  const primaryFeedback =
    orderedFeedback.find((item) => item.id === focusFeedbackId) ??
    orderedFeedback.find((item) => item.status === 'open') ??
    orderedFeedback[0];
  const history = orderedFeedback.filter((item) => item.id !== primaryFeedback?.id);
  const hasOpen = myFeedback.some((item) => item.status === 'open');
  const canSendFeedback = isAssignee && !task.isPersonal && !unavailable && !hasOpen;
  const latestFeedback = orderedFeedback[0];
  const renderFeedback = (item: TaskFeedback) => (
    <FeedbackCard
      key={item.id}
      feedback={item}
      task={task}
      canAnswer={isManager}
      canRespond={isManager && item.id === latestFeedback?.id}
      focused={item.id === focusFeedbackId}
    />
  );

  return (
    <CollapsibleCard title="Feedback" defaultExpanded={!defaultCollapsed}>
      {unavailable && (
        <p role="status" className="text-muted">
          Task feedback could not be loaded.
        </p>
      )}
      {primaryFeedback ? (
        <ul>{renderFeedback(primaryFeedback)}</ul>
      ) : (
        !unavailable && <p className="text-muted">No feedback yet.</p>
      )}
      {history.length > 0 && (
        <details className="feedback-history">
          <summary>
            <Icon name="chevronDown" size={13} />
            <span>Show {history.length} more</span>
            <span>Hide additional feedback</span>
          </summary>
          <ul>{history.map(renderFeedback)}</ul>
        </details>
      )}
      {canSendFeedback && (
        <div className="feedback-compose">
          <FeedbackComposer
            taskId={task.id}
            projectId={task.projectId}
            currentDue={task.dueDate}
            onClose={onClose}
          />
        </div>
      )}
    </CollapsibleCard>
  );
}

const REASON_ICONS = {
  deadline: 'calendar',
  scope: 'layers',
  assignee: 'user',
  other: 'chat',
} as const satisfies Record<FeedbackReason, IconName>;

/**
 * The member's side of the thread: asking for a change.
 *
 * Accepting the task is not here. It is a status change like any other, so it lives in the
 * modal footer with the rest of them — when this section offered it too, a pending task
 * showed two Accept buttons.
 */
function FeedbackComposer({
  taskId,
  projectId,
  currentDue,
  onClose,
}: {
  taskId: number;
  projectId: number;
  currentDue: string | null;
  onClose?: () => void;
}) {
  const { sendFeedback } = useInboxActions(projectId);
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<FeedbackReason>('deadline');
  const [message, setMessage] = useState('');
  const [proposed, setProposed] = useState<string | null>(null);
  const messageId = useId();
  const scopeHintId = `${messageId}-scope-hint`;
  const isScope = reason === 'scope';

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    sendFeedback.mutate(
      { taskId, reason, message, proposedDueDate: reason === 'deadline' ? proposed : null },
      {
        onSuccess: () => {
          showToast('Feedback sent to your manager.', 'success');
          setOpen(false);
          setMessage('');
          setProposed(null);
          onClose?.();
        },
      },
    );
  };

  if (!open) {
    return (
      <div className="feedback-compose-actions">
        <Button variant="ghost" icon="chat" size="sm" onClick={() => setOpen(true)}>
          Send feedback
        </Button>
      </div>
    );
  }

  return (
    <form className="manage-form" aria-label="Send feedback" onSubmit={submit}>
      <div className="manage-field">
        <span>What needs to change?</span>
        <div className="feedback-reason-options" role="group" aria-label="What needs to change?">
          {(Object.keys(REASON_ICONS) as FeedbackReason[]).map((option) => (
            <button
              key={option}
              className="feedback-reason-option"
              data-reason={option}
              type="button"
              aria-pressed={reason === option}
              onClick={() => setReason(option)}
            >
              <Icon name={REASON_ICONS[option]} size={16} />
              {REASON_LABEL[option]}
            </button>
          ))}
        </div>
      </div>
      {reason === 'deadline' && (
        <div className="manage-field">
          <span>New deadline you suggest</span>
          <DateInput
            label="Suggested deadline"
            value={proposed}
            placeholder={currentDue ? `Now ${formatShort(currentDue)}` : 'Pick a date'}
            onChange={(v) => setProposed(v || null)}
          />
        </div>
      )}
      <div className={cn('manage-field', isScope && 'feedback-scope-field')}>
        <label htmlFor={messageId}>{isScope ? 'Requested scope change' : 'Message'}</label>
        {isScope && (
          <span className="feedback-scope-hint" id={scopeHintId}>
            What should be added, removed, or clarified?
          </span>
        )}
        <textarea
          id={messageId}
          aria-describedby={isScope ? scopeHintId : undefined}
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={isScope ? 'e.g. Review the desktop flow only.' : 'Explain what is wrong'}
          required
        />
      </div>
      {sendFeedback.error && <div className="form-error">{sendFeedback.error.message}</div>}
      <div className="manage-form-actions">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          variant="primary"
          type="submit"
          disabled={!message.trim() || sendFeedback.isPending}
        >
          Send feedback
        </Button>
      </div>
    </form>
  );
}

function FeedbackCard({
  feedback,
  task,
  canAnswer,
  canRespond,
  focused,
}: {
  feedback: TaskFeedback;
  task: ManagedTask;
  canAnswer: boolean;
  canRespond: boolean;
  focused: boolean;
}) {
  const memberOf = useMemberLookup(task.projectId);
  const from = memberOf(feedback.fromId);
  const status = FEEDBACK_STATUS[feedback.status];
  const [mode, setMode] = useState<'idle' | 'resend' | 'reject' | 'reply'>('idle');
  const ref = useRef<HTMLLIElement>(null);
  const isOpen = feedback.status === 'open';
  // A task that is still waiting to be accepted can be edited and resent; once it is on the
  // board there is nothing to resend, so the manager replies instead.
  const canResend = task.status === 'pending-accept';

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focused]);

  return (
    <li ref={ref} className={cn('feedback-card', focused && 'is-focused', `is-${feedback.status}`)}>
      <div className="feedback-head">
        {canAnswer && (
          <>
            <Avatar member={from} />
            <strong>{from?.name ?? 'A member'}</strong>
          </>
        )}
        <span className="feedback-reason" data-reason={feedback.reason}>
          <Icon name={REASON_ICONS[feedback.reason]} size={13} />
          {REASON_LABEL[feedback.reason]}
        </span>
        <Tag tone={status.tone}>{isOpen && canAnswer ? 'Needs review' : status.label}</Tag>
      </div>
      {feedback.reason === 'scope' ? (
        <div className="feedback-scope-request">
          <strong>Requested change</strong>
          <p className="feedback-message">{feedback.message}</p>
        </div>
      ) : (
        <p className="feedback-message">{feedback.message}</p>
      )}
      {feedback.proposedDueDate && (
        <p className="feedback-proposal">
          <Icon name="calendar" size={13} />
          Proposed deadline: {formatLong(feedback.proposedDueDate)}
        </p>
      )}
      {feedback.reply && (
        <div className="feedback-answer">
          <strong>Manager reply</strong>
          <p>{feedback.reply}</p>
        </div>
      )}

      {/* Manager actions: latest feedback only */}
      {canRespond && mode === 'idle' && (isOpen || feedback.status === 'resent') && (
        <div className="feedback-actions">
          {!canResend ? (
            <Button variant="ghost" size="xs" onClick={() => setMode('reply')}>
              {feedback.reply ? 'Edit reply' : 'Reply'}
            </Button>
          ) : (
            isOpen && (
              <>
                <Button variant="ghost" size="xs" onClick={() => setMode('reject')}>
                  Reject
                </Button>

                <Button
                  variant="primary"
                  size="xs"
                  icon="refresh"
                  onClick={() => setMode('resend')}
                >
                  Resend Update
                </Button>
              </>
            )
          )}
        </div>
      )}

      {/* Reply form */}
      {canRespond && !canResend && mode === 'reply' && (
        <FeedbackReplyForm feedback={feedback} onClose={() => setMode('idle')} />
      )}

      {/* Reject / Resend form */}
      {canRespond && canResend && isOpen && (mode === 'reject' || mode === 'resend') && (
        <AnswerForm feedback={feedback} task={task} mode={mode} onCancel={() => setMode('idle')} />
      )}
    </li>
  );
}

function FeedbackReplyForm({ feedback, onClose }: { feedback: TaskFeedback; onClose: () => void }) {
  const [reply, setReply] = useState(feedback.reply ?? '');
  const { reply: mutation } = useInboxActions(feedback.projectId);
  const showToast = useToast();

  const submitReply = (event: SubmitEvent) => {
    event.preventDefault();
    const message = reply.trim();
    if (!message || mutation.isPending) return;
    mutation.mutate(
      { taskId: feedback.taskId, feedbackId: feedback.id, note: message },
      {
        onSuccess: () => {
          showToast('Reply sent.', 'success');
          onClose();
        },
      },
    );
  };

  return (
    <form className="feedback-form" onSubmit={submitReply}>
      <label className="manage-field">
        <span>Reply to member</span>
        <textarea
          rows={3}
          value={reply}
          required
          onChange={(event) => setReply(event.target.value)}
        />
      </label>
      {mutation.isError && (
        <p className="form-error" role="alert">
          {taskApiError(mutation.error, 'Could not send the reply. Try again.')}
        </p>
      )}
      <div className="feedback-actions">
        <Button size="xs" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="xs"
          variant="primary"
          type="submit"
          disabled={!reply.trim() || mutation.isPending}
        >
          {mutation.isPending ? 'Sending…' : 'Send reply'}
        </Button>
      </div>
    </form>
  );
}

function AnswerForm({
  feedback,
  task,
  mode,
  onCancel,
}: {
  feedback: TaskFeedback;
  task: ManagedTask;
  mode: 'resend' | 'reject';
  onCancel: () => void;
}) {
  const { resend, reject } = useInboxActions(task.projectId);
  const showToast = useToast();

  // Workspace options
  const { data: members = [] } = useMembers(task.projectId);
  const purposes = useScopePurposes(task.projectId);
  const sprints = useScopeSprints(task.projectId);

  // Editable task fields
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? '');
  const [assigneeId, setAssigneeId] = useState<number | null>(task.assigneeId);
  const [purposeId, setPurposeId] = useState<number | null>(task.purpose_id);
  const [sprintId, setSprintId] = useState<number | null>(task.sprint_id);
  const [dueDate, setDueDate] = useState<string | null>(feedback.proposedDueDate ?? task.dueDate);
  const [note, setNote] = useState('');

  const pending = resend.isPending || reject.isPending;
  const error = resend.error ?? reject.error;

  // Synchronize when task data changes
  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description ?? '');
    setAssigneeId(task.assigneeId);
    setPurposeId(task.purpose_id);
    setSprintId(task.sprint_id);
    setDueDate(feedback.proposedDueDate ?? task.dueDate);
  }, [
    task.title,
    task.description,
    task.assigneeId,
    task.purpose_id,
    task.sprint_id,
    task.dueDate,
    feedback.proposedDueDate,
  ]);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();

    if (mode === 'resend') {
      if (!title.trim()) return;

      if (!assigneeId) {
        showToast('Please select an assignee.', 'warn');
        return;
      }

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
            showToast('Task updated and resent successfully.', 'success');
            onCancel();
          },
        },
      );
    } else {
      reject.mutate(
        {
          feedbackId: feedback.id,
          taskId: task.id,
          note,
        },
        {
          onSuccess: () => {
            showToast(
              task.status === 'pending-accept'
                ? 'Feedback rejected. The task moved to To Do.'
                : 'Feedback rejected.',
              'info',
            );
            onCancel();
          },
        },
      );
    }
  };

  return (
    <form className="feedback-form" onSubmit={submit}>
      {mode === 'resend' && (
        <>
          <h4>Update task details</h4>

          <label className="manage-field">
            <span>Task title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </label>

          <label className="manage-field">
            <span>Description</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label className="manage-field">
            <span>Assignee</span>
            <select
              value={assigneeId ?? ''}
              onChange={(e) => setAssigneeId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Select assignee</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName || m.name || `Member #${m.id}`}
                </option>
              ))}
            </select>
          </label>

          <label className="manage-field">
            <span>Purpose</span>
            <select
              value={purposeId ?? ''}
              onChange={(e) => setPurposeId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">No purpose</option>
              {purposes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.description}
                </option>
              ))}
            </select>
          </label>

          <label className="manage-field">
            <span>Sprint</span>
            <select
              value={sprintId ?? ''}
              onChange={(e) => setSprintId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">No sprint</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <div className="manage-field">
            <span>Deadline</span>
            <DateInput
              label="Task deadline"
              value={dueDate}
              onChange={(v) => setDueDate(v || null)}
            />
          </div>

          <div className="divider" />
        </>
      )}

      <h4>{mode === 'resend' ? 'Reply to member' : 'Reason for rejection'}</h4>

      <label className="manage-field">
        <span>{mode === 'resend' ? 'Note to member (optional)' : 'Note (optional)'}</span>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            mode === 'resend' ? 'Explain the changes made...' : 'Why the task stays as it is'
          }
        />
      </label>

      {error && <div className="form-error">{error.message}</div>}

      <div className="feedback-actions">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>

        <Button
          variant={mode === 'resend' ? 'primary' : 'red'}
          size="sm"
          type="submit"
          disabled={pending || (mode === 'resend' && (!title.trim() || !assigneeId))}
        >
          {pending ? 'Saving...' : mode === 'resend' ? 'Update and resend task' : 'Reject feedback'}
        </Button>
      </div>
    </form>
  );
}
