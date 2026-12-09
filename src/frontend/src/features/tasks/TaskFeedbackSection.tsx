import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { Avatar, Button, DateInput, Icon, type IconName } from '@/components/ui';
import { FEEDBACK_STATUS, REASON_LABEL, useInboxActions } from '@/features/notifications';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup } from '@/hooks/useWorkspace';
import { taskApiError } from '@/services/api/tasks';
import type { FeedbackReason, ManagedTask, TaskFeedback } from '@/types';
import { cn } from '@/utils/cn';
import { formatMedium, formatShort } from '@/utils/date';
import { CollapsibleCard } from './editPanelParts';
import { ResendTaskModal } from './ResendTaskModal';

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
      isLatest={item.id === latestFeedback?.id}
      user_id={user_id}
      focused={item.id === focusFeedbackId}
    />
  );

  return (
    <CollapsibleCard title="Feedback" defaultExpanded={!defaultCollapsed}>
      <div className="feedback-thread">
        {unavailable && (
          <p role="status" className="feedback-empty">
            Task feedback could not be loaded.
          </p>
        )}
        {primaryFeedback ? (
          <ul>{renderFeedback(primaryFeedback)}</ul>
        ) : (
          !unavailable && <p className="feedback-empty">No feedback yet.</p>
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
      </div>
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
      {/* The scope field used to sit in a blue tinted frame (`feedback-scope-field`); the
          prompt under the label does that job without another box. */}
      <div className="manage-field">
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
  isLatest,
  user_id,
  focused,
}: {
  feedback: TaskFeedback;
  task: ManagedTask;
  canAnswer: boolean;
  canRespond: boolean;
  /** The newest exchange in the thread: the only one whose state still says anything. */
  isLatest: boolean;
  user_id: number;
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

  /*
   * The card this replaced, kept for reference. It wrapped every entry in its own bordered
   * box, carried the author inside the head row, and ended the row with a toned <Tag>, so a
   * single entry showed a reason chip, a status tag and an amber edge at once:
   *
   * <li ref={ref} className={cn('feedback-card', focused && 'is-focused', `is-${feedback.status}`)}>
   *   <div className="feedback-head">
   *     {canAnswer && (
   *       <>
   *         <Avatar member={from} />
   *         <strong>{from?.name ?? 'A member'}</strong>
   *       </>
   *     )}
   *     <span className="feedback-reason" data-reason={feedback.reason}>
   *       <Icon name={REASON_ICONS[feedback.reason]} size={13} />
   *       {REASON_LABEL[feedback.reason]}
   *     </span>
   *     <Tag tone={status.tone}>{isOpen && canAnswer ? 'Needs review' : status.label}</Tag>
   *   </div>
   *   ... message, proposal, reply and the actions, all as direct children of the <li>
   * </li>
   *
   * And the flat entry that replaced it, before the thread became a chat — one left-aligned
   * block per exchange, with the manager's answer as a filled box inside it:
   *
   * <li ref={ref} className={cn('feedback-entry', focused && 'is-focused')} data-status={feedback.status}>
   *   {canAnswer && <Avatar member={from} />}
   *   <div className="feedback-entry-body">
   *     <div className="feedback-head">
   *       {canAnswer && <strong>{from?.name ?? 'A member'}</strong>}
   *       <span className="feedback-reason" data-reason={feedback.reason}>...</span>
   *       <span className="feedback-state">{isOpen && canAnswer ? 'Needs review' : status.label}</span>
   *     </div>
   *     {feedback.reason === 'scope' ? (
   *       <div className="feedback-scope-request">
   *         <strong>Requested change</strong>
   *         <p className="feedback-message">{feedback.message}</p>
   *       </div>
   *     ) : (
   *       <p className="feedback-message">{feedback.message}</p>
   *     )}
   *     {feedback.proposedDueDate && <p className="feedback-proposal">...</p>}
   *     {feedback.reply && (
   *       <div className="feedback-answer">
   *         <strong>Manager reply</strong>
   *         <p>{feedback.reply}</p>
   *       </div>
   *     )}
   *     ... the actions and the forms
   *   </div>
   * </li>
   */
  // Who is on each side. The member who asked always speaks from the left and the manager
  // always answers from the right, whichever of the two is reading: the thread then looks the
  // same to both of them, and matches the Feedback the task's history and notifications show.
  // Sides follow whoever is reading, the way a chat does: your own messages on the right, in
  // the app's blue, and the other person's on the left in grey. So the request is on the right
  // for the member who wrote it and on the left for their manager, and the answer the other way
  // round. Your own side needs no name or face; only the other person is named.
  const askedByMe = feedback.fromId === user_id;
  const answeredByMe = canAnswer;
  const statusLabel = isOpen && canAnswer ? 'Needs review' : status.label;
  // A scope request is a list of changes rather than a remark, so it says so above the text.
  const bubbleLabel =
    feedback.reason === 'scope' ? 'Requested change' : REASON_LABEL[feedback.reason];

  return (
    <li
      ref={ref}
      className={cn('feedback-exchange', focused && 'is-focused')}
      data-status={feedback.status}
    >
      <div className={cn('chat-row', askedByMe ? 'from-me' : 'from-them')}>
        {!askedByMe && <Avatar member={from} />}
        <div className="chat-stack">
          {!askedByMe && <span className="chat-author">{from?.name ?? 'A member'}</span>}
          <div className="chat-bubble">
            <span className="chat-bubble-label">
              <Icon name={REASON_ICONS[feedback.reason]} size={11} />
              {bubbleLabel}
            </span>
            <p className="feedback-message">{feedback.message}</p>
            {feedback.proposedDueDate && (
              <p className="chat-proposal">
                <Icon name="calendar" size={13} />
                Proposed deadline
                <strong>{formatMedium(feedback.proposedDueDate)}</strong>
              </p>
            )}
          </div>
        </div>
      </div>
      {isLatest && !feedback.reply && (
        <span className={cn('chat-receipt', askedByMe ? 'on-right' : 'on-left')}>
          {statusLabel}
        </span>
      )}

      {feedback.reply && (
        <div className={cn('chat-row', answeredByMe ? 'from-me' : 'from-them')}>
          {/* The answer is the manager's, but which manager wrote it is not in a feedback row,
              so the role takes the place of a face rather than a stand-in person. */}
          {!answeredByMe && (
            <span className="chat-face" aria-hidden="true">
              <Icon name="shieldCheck" size={12} />
            </span>
          )}
          <div className="chat-stack">
            {!answeredByMe && <span className="chat-author">Manager</span>}
            <div className="chat-bubble">
              <p className="feedback-message">{feedback.reply}</p>
            </div>
          </div>
        </div>
      )}
      {isLatest && feedback.reply && (
        <span className={cn('chat-receipt', answeredByMe ? 'on-right' : 'on-left')}>
          {statusLabel}
        </span>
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
                  Resend update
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

      {/* Rejecting stays here, in the thread it answers. */}
      {canRespond && canResend && isOpen && mode === 'reject' && (
        <RejectForm feedback={feedback} task={task} onCancel={() => setMode('idle')} />
      )}

      {/* Resending reopens the Create task form, so it takes the whole dialog. */}
      {canRespond && canResend && isOpen && mode === 'resend' && (
        <ResendTaskModal
          task={task}
          feedback={feedback}
          user_id={user_id}
          onClose={() => setMode('idle')}
        />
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

/**
 * Rejecting a change request: the task stays as written, and the manager says why.
 *
 * It stays inline in the thread, because the answer is a sentence rather than a form. Resending
 * instead reopens the Create task form in its own dialog (`ResendTaskModal`).
 */
function RejectForm({
  feedback,
  task,
  onCancel,
}: {
  feedback: TaskFeedback;
  task: ManagedTask;
  onCancel: () => void;
}) {
  const { reject } = useInboxActions(task.projectId);
  const showToast = useToast();
  const [note, setNote] = useState('');

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (reject.isPending) return;
    reject.mutate(
      { feedbackId: feedback.id, taskId: task.id, note },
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
  };

  return (
    <form className="feedback-form" onSubmit={submit}>
      <h4>Reason for rejection</h4>

      <label className="manage-field">
        <span>Note (optional)</span>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why the task stays as it is"
        />
      </label>

      {reject.error && <div className="form-error">{reject.error.message}</div>}

      <div className="feedback-actions">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="red" size="sm" type="submit" disabled={reject.isPending}>
          {reject.isPending ? 'Saving...' : 'Reject feedback'}
        </Button>
      </div>
    </form>
  );
}
