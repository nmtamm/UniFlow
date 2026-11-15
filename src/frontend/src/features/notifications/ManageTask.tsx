import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Avatar,
  Button,
  DateInput,
  EmptyState,
  Icon,
  Panel,
  Segmented,
  Tag,
} from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { FeedbackReason, TaskFeedback } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatLong, formatShort, today } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { FEEDBACK_STATUS, inboxTime, isManagerOf, REASON_LABEL } from './logic';
import { useInboxActions, useProjectRoles, useTaskDetail } from './useInbox';

function relativeDue(dueDate: string): string {
  const days = diffDays(today(), dueDate);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1) return `In ${days} days`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

/**
 * One task opened from a notification. The assignee can send feedback; managers of the project
 * see their members' feedback and resend the task or reject the feedback.
 */
export function ManageTask({
  taskId,
  focusFeedbackId,
  onClose,
}: {
  taskId: string;
  focusFeedbackId: string | null;
  onClose?: () => void;
}) {
  const { session } = useSession();
  const memberId = session?.member.id ?? '';
  const { data, isLoading, error } = useTaskDetail(taskId);
  const { data: roles = {} } = useProjectRoles();
  const user_id = session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projects } = useProjectScope(clean_user_id || '');
  const memberOf = useMemberLookup();

  if (isLoading) return <div className="text-muted">Loading…</div>;
  if (error || !data) {
    return (
      <Panel>
        <EmptyState title="Task not found">
          {error?.message ?? 'This task no longer exists.'}
        </EmptyState>
      </Panel>
    );
  }

  const { task, feedback, assignedById } = data;
  const isAssignee = task.assigneeId === memberId;
  const isManager = isManagerOf(roles, task.projectId, memberId);
  const assignee = memberOf(task.assigneeId);
  const assignedBy = memberOf(assignedById);
  const project = projects.find((p) => p.id === task.projectId);
  const dueSoon = task.dueDate !== null && diffDays(today(), task.dueDate) <= 1;

  const myFeedback = feedback.filter((f) => f.fromId === memberId);
  const visibleFeedback = isManager ? feedback : myFeedback;
  const hasOpen = myFeedback.some((f) => f.status === 'open');

  return (
    <div className="manage-layout">
      <Panel className="manage-task">
        <div className="manage-tags">
          {task.status && task.status !== 'pending' ? (
            <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
          ) : (
            <Tag tone={task.memberReady ? 'green' : 'amber'}>
              {task.memberReady ? 'Accepted' : 'Waiting for the assignee'}
            </Tag>
          )}
          <Tag tone="ghost">{project?.name ?? task.projectId}</Tag>
          {task.isRework && <Tag tone="purple">Rework</Tag>}
        </div>
        <h2 className="manage-title">{task.title}</h2>
        {task.description && (
          <p className="manage-desc whitespace-pre-line break-words">{task.description}</p>
        )}

        <div className={cn('manage-deadline', dueSoon && 'is-soon')}>
          <Icon name="calendar" size={18} />
          <div>
            <span className="manage-deadline-date">
              {task.dueDate ? formatLong(task.dueDate) : 'No deadline yet'}
            </span>
            {task.dueDate && (
              <span className="manage-deadline-rel">{relativeDue(task.dueDate)}</span>
            )}
          </div>
        </div>

        <dl className="manage-details">
          <div>
            <dt>Assignee</dt>
            <dd>
              <Avatar member={assignee} />
              {assignee?.name ?? 'Unassigned'}
            </dd>
          </div>
          {assignedBy && (
            <div>
              <dt>Assigned by</dt>
              <dd>
                <Avatar member={assignedBy} />
                {assignedBy.name}
              </dd>
            </div>
          )}
          {task.purpose && (
            <div>
              <dt>Purpose</dt>
              <dd>{task.purpose}</dd>
            </div>
          )}
          {task.sprint && (
            <div>
              <dt>Sprint</dt>
              <dd>{task.sprint}</dd>
            </div>
          )}
        </dl>

        {task.resources.length > 0 && (
          <div className="manage-links">
            <h3>Links</h3>
            <ul>
              {task.resources.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    <Icon name="link" size={13} />
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <div className="manage-aside">
        {isAssignee && !isManager && (
          <FeedbackComposer
            taskId={task.id}
            currentDue={task.dueDate}
            hasOpen={hasOpen}
            canAccept={!task.memberReady && (task.status === null || task.status === 'pending')}
            onClose={onClose}
          />
        )}

        {visibleFeedback.length > 0 && (
          <section className="manage-feedback" aria-labelledby="manage-feedback-title">
            <h3 id="manage-feedback-title">
              {isManager ? 'Feedback from members' : 'Your feedback'}
            </h3>
            <ul>
              {visibleFeedback.map((f) => (
                <FeedbackCard
                  key={f.id}
                  feedback={f}
                  currentDue={task.dueDate}
                  canAnswer={isManager}
                  focused={f.id === focusFeedbackId}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

const REASONS: Array<{ value: FeedbackReason; label: string }> = (
  ['deadline', 'scope', 'assignee', 'other'] as const
).map((value) => ({ value, label: REASON_LABEL[value] }));

function FeedbackComposer({
  taskId,
  currentDue,
  hasOpen,
  canAccept,
  onClose,
}: {
  taskId: string;
  currentDue: string | null;
  hasOpen: boolean;
  canAccept: boolean;
  onClose?: () => void;
}) {
  const { sendFeedback, accept } = useInboxActions();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<FeedbackReason>('deadline');
  const [message, setMessage] = useState('');
  const [proposed, setProposed] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    sendFeedback.mutate(
      { taskId, reason, message, proposedDueDate: reason === 'deadline' ? proposed : null },
      {
        onSuccess: () => {
          showToast('Feedback sent to your manager.', 'success');
          setOpen(false);
          setMessage('');
          setProposed(null);
        },
      },
    );
  };

  if (!open) {
    return (
      <div className="manage-box">
        <h3>{canAccept ? 'Ready to start?' : 'Something wrong with this task?'}</h3>
        {canAccept && (
          <Button
            variant="primary"
            icon="check"
            block
            className="manage-accept"
            disabled={accept.isPending}
            onClick={() =>
              accept.mutate(taskId, {
                onSuccess: () => {
                  showToast('Task accepted.', 'success');
                  onClose?.();
                },
              })
            }
          >
            Accept task
          </Button>
        )}
        <Button
          variant="ghost"
          icon="chat"
          block
          disabled={hasOpen}
          title={hasOpen ? 'Your manager has not answered your last feedback yet' : undefined}
          onClick={() => setOpen(true)}
        >
          {hasOpen ? 'Waiting for your manager' : 'Send feedback'}
        </Button>
      </div>
    );
  }

  return (
    <form className="manage-box manage-form" onSubmit={submit}>
      <h3>Send feedback</h3>
      <div className="manage-field">
        <span id="feedback-reason">What needs to change?</span>
        <Segmented
          label="What needs to change?"
          options={REASONS}
          value={reason}
          onChange={setReason}
        />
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
      <label className="manage-field">
        <span>Message</span>
        <textarea
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Explain what is wrong"
          required
        />
      </label>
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
  currentDue,
  canAnswer,
  focused,
}: {
  feedback: TaskFeedback;
  currentDue: string | null;
  canAnswer: boolean;
  focused: boolean;
}) {
  const memberOf = useMemberLookup();
  const from = memberOf(feedback.fromId);
  const status = FEEDBACK_STATUS[feedback.status];
  const [mode, setMode] = useState<'idle' | 'resend' | 'reject'>('idle');
  const ref = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'center' });
  }, [focused]);

  return (
    <li ref={ref} className={cn('feedback-card', focused && 'is-focused', `is-${feedback.status}`)}>
      <div className="feedback-head">
        <Avatar member={from} />
        <strong>{from?.name ?? 'A member'}</strong>
        <Tag tone="amber">{REASON_LABEL[feedback.reason]}</Tag>
        <span className="feedback-time">{inboxTime(feedback.createdAt)}</span>
      </div>
      <p className="feedback-message">{feedback.message}</p>
      {feedback.proposedDueDate && (
        <p className="feedback-proposal">
          <Icon name="calendar" size={13} />
          {feedback.status === 'open'
            ? `Suggests ${formatShort(feedback.proposedDueDate)}${currentDue ? ` instead of ${formatShort(currentDue)}` : ''}`
            : `Suggested ${formatShort(feedback.proposedDueDate)}`}
        </p>
      )}

      {feedback.status !== 'open' && (
        <div className="feedback-answer">
          <Tag tone={status.tone}>{status.label}</Tag>
          {feedback.reply && <span>{feedback.reply}</span>}
        </div>
      )}
      {feedback.status === 'open' && !canAnswer && (
        <div className="feedback-answer">
          <Tag tone={status.tone}>{status.label}</Tag>
        </div>
      )}

      {feedback.status === 'open' && canAnswer && mode === 'idle' && (
        <div className="feedback-actions">
          <Button variant="ghost" size="sm" onClick={() => setMode('reject')}>
            Reject
          </Button>
          <Button variant="primary" size="sm" icon="refresh" onClick={() => setMode('resend')}>
            Resend
          </Button>
        </div>
      )}
      {feedback.status === 'open' && canAnswer && mode !== 'idle' && (
        <AnswerForm
          feedback={feedback}
          currentDue={currentDue}
          mode={mode}
          onCancel={() => setMode('idle')}
        />
      )}
    </li>
  );
}

function AnswerForm({
  feedback,
  currentDue,
  mode,
  onCancel,
}: {
  feedback: TaskFeedback;
  currentDue: string | null;
  mode: 'resend' | 'reject';
  onCancel: () => void;
}) {
  const { resend, reject } = useInboxActions();
  const showToast = useToast();
  const memberOf = useMemberLookup();
  const name = memberOf(feedback.fromId)?.name ?? 'the member';
  const [dueDate, setDueDate] = useState<string | null>(feedback.proposedDueDate ?? currentDue);
  const [note, setNote] = useState('');
  const pending = resend.isPending || reject.isPending;
  const error = resend.error ?? reject.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'resend') {
      if (!dueDate) return;
      resend.mutate(
        { feedbackId: feedback.id, dueDate, note },
        { onSuccess: () => showToast(`Task resent to ${name}.`, 'success') },
      );
    } else {
      reject.mutate(
        { feedbackId: feedback.id, note },
        { onSuccess: () => showToast(`Feedback rejected. ${name} has been told.`, 'info') },
      );
    }
  };

  return (
    <form className="feedback-form" onSubmit={submit}>
      {mode === 'resend' && (
        <div className="manage-field">
          <span>Deadline</span>
          <DateInput label="New deadline" value={dueDate} onChange={(v) => v && setDueDate(v)} />
        </div>
      )}
      <label className="manage-field">
        <span>Note to {name} (optional)</span>
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={mode === 'resend' ? 'What changed' : 'Why the task stays as it is'}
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
          disabled={pending || (mode === 'resend' && !dueDate)}
        >
          {mode === 'resend' ? 'Resend task' : 'Reject feedback'}
        </Button>
      </div>
    </form>
  );
}
