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
import { useMemberLookup, useTaskDivisionFeedback, useReplyDivisionFeedback, useScopeMembers, useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { FeedbackReason, TaskFeedback, DivisionFeedback, ManagedTask } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatLong, formatShort, today } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { FEEDBACK_STATUS, isManagerOf, REASON_LABEL } from './logic';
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
  taskId: number;
  focusFeedbackId: number | null;
  onClose?: () => void;
}) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projects, scope } = useProjectScope(user_id);
  const memberOf = useMemberLookup();
  const { data, isLoading, error } = useTaskDetail(taskId);
  const {
    data: divisionFeedback = [],
    isLoading: feedbackLoading,
  } = useTaskDivisionFeedback(
    user_id,
    data?.task.projectId ?? 0
  );
  const { data: roles = {} } = useProjectRoles(user_id, Number(scope));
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

  const { task, feedback } = data;
  const isAssignee = task.assigneeId === user_id;
  const isManager = isManagerOf(roles, task.projectId, user_id);
  const taskDivisionFeedback = divisionFeedback.filter(
    (f) => f.taskId === task.id
  );

  const visibleDivisionFeedback = isManager
    ? taskDivisionFeedback
    : taskDivisionFeedback.filter((f) => f.memberId === user_id);

  const assignee = memberOf(task.assigneeId);
  const project = projects.find((p) => p.id === task.projectId);
  const dueSoon = task.dueDate !== null && diffDays(today(), task.dueDate) <= 1;

  const myFeedback = feedback.filter((f) => f.fromId === user_id);
  const visibleFeedback = isManager ? feedback : myFeedback;
  const hasOpen = myFeedback.some((f) => f.status === 'open');


  return (
    <div className="manage-layout">
      <Panel className="manage-task">
        <div className="manage-tags">
          {task.status && task.status !== 'pending-accept' ? (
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
              {assignee?.fullName || assignee?.name || 'Unassigned'}
            </dd>
          </div>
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
            canAccept={!task.memberReady && (task.status === null || task.status === 'pending-accept')}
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
                  task={task}
                  canAnswer={isManager}
                  focused={f.id === focusFeedbackId}
                />
              ))}
            </ul>
          </section>
        )}
        {/* {!feedbackLoading && visibleDivisionFeedback.length > 0 && (
          <section className="manage-feedback">
            <h3>Assignment Feedback History</h3>

            <ul>
              {visibleDivisionFeedback.map((f) => (
                <DivisionFeedbackCard
                  key={f.id}
                  feedback={f}
                  task={task}
                  userId={user_id}
                  projectId={task.projectId}
                  canAnswer={isManager}
                />
              ))}
            </ul>
          </section>
        )} */}
      </div>
    </div>
  );
}

const REASONS: Array<{ value: FeedbackReason; label: string }> = (
  ['deadline', 'scope', 'assignee', 'other'] as const
).map((value) => ({ value, label: REASON_LABEL[value] }));
function DivisionFeedbackCard({
  feedback,
  task,
  userId,
  projectId,
  canAnswer,
}: {
  feedback: DivisionFeedback;
  task: ManagedTask;
  userId: number;
  projectId: number;
  canAnswer: boolean;
}) {
  const memberOf = useMemberLookup();
  const member = memberOf(feedback.memberId);
  const showToast = useToast();

  const replyMutation = useReplyDivisionFeedback(userId, projectId);

  const [reply, setReply] = useState('');
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? '');
  const [dueDate, setDueDate] = useState<string | null>(task.dueDate);

  // Keep the form synchronized when refreshed task data arrives.
  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description ?? '');
    setDueDate(task.dueDate);
  }, [task.title, task.description, task.dueDate]);

  // Display the latest reply immediately.
  const [displayReply, setDisplayReply] = useState(feedback.reply ?? '');

  useEffect(() => {
    setDisplayReply(feedback.reply ?? '');
  }, [feedback.reply]);

  const submitReply = (event: FormEvent) => {
    event.preventDefault();

    if (!reply.trim() || !title.trim()) return;

    const previousReply = displayReply;
    const newReply = reply.trim();

    // Optimistically update the displayed reply.
    setDisplayReply(newReply);

    replyMutation.mutate(
      {
        feedbackId: feedback.id,
        reply: newReply,
      },
      {
        onSuccess: () => {
          showToast('Task updated and reply sent successfully.', 'success');
          setReply('');
        },
        onError: () => {
          // Restore the previous reply if the request fails.
          setDisplayReply(previousReply);
        },
      }
    );
  };

  return (
    <li className="feedback-card">
      <div className="feedback-head">
        <Avatar member={member} />
        <strong>{member?.name ?? 'Member'}</strong>
      </div>

      {/* Original member feedback */}
      <div className="feedback-message">
        <strong>Member feedback</strong>
        <p>{feedback.note}</p>
      </div>

      {/* Manager's reply */}
      {displayReply && (
        <div className="feedback-answer">
          <Tag tone="success">Manager replied</Tag>
          <p>{displayReply}</p>
        </div>
      )}

      {/* Manager edit form */}
      {canAnswer && (
        <form onSubmit={submitReply} className="feedback-form">
          <h4>Update task details</h4>

          <label className="manage-field">
            <span>Task title</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>

          <label className="manage-field">
            <span>Description</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="manage-field">
            <span>Deadline</span>
            <DateInput
              label="Task deadline"
              value={dueDate}
              onChange={setDueDate}
            />
          </div>

          <div className="divider" />

          <h4>Reply to member</h4>

          <textarea
            rows={3}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder="Explain your decision or the changes made..."
            required
          />

          {replyMutation.error && (
            <div className="form-error">
              {replyMutation.error.message}
            </div>
          )}

          <Button
            type="submit"
            size="sm"
            variant="primary"
            disabled={
              !reply.trim() ||
              !title.trim() ||
              replyMutation.isPending
            }
          >
            {replyMutation.isPending
              ? 'Saving...'
              : feedback.reply
                ? 'Update task and reply'
                : 'Update task and send reply'}
          </Button>
        </form>
      )}
    </li>
  );
}
function FeedbackComposer({
  taskId,
  currentDue,
  hasOpen,
  canAccept,
  onClose,
}: {
  taskId: number;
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
          onClose?.();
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
  task,
  canAnswer,
  focused,
}: {
  feedback: TaskFeedback;
  task: ManagedTask;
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
      </div>
      <p className="feedback-message">{feedback.message}</p>
      {feedback.proposedDueDate && (
        <p className="feedback-proposal">
          <Icon name="calendar" size={13} />
          {feedback.status === 'open'
            ? `Proposed new deadline: ${formatLong(feedback.proposedDueDate)}`
            : `Proposed deadline was: ${formatLong(feedback.proposedDueDate)}`}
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
          task={task}
          mode={mode}
          onCancel={() => setMode('idle')}
          onResendSuccess={mode === 'resend'}
        />
      )}
    </li>
  );
}


function AnswerForm({
  feedback,
  task,
  mode,
  onCancel,
  onClose,
}: {
  feedback: TaskFeedback;
  task: ManagedTask;
  mode: 'resend' | 'reject';
  onCancel: () => void;
  onResendSuccess: boolean;
  onClose?: () => void;
}) {
  const { resend, reject } = useInboxActions();
  const showToast = useToast();

  // Workspace options
  const members = useScopeMembers();
  const purposes = useScopePurposes();
  const sprints = useScopeSprints();

  // Editable task fields
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? '');
  const [assigneeId, setAssigneeId] = useState<number | null>(
    task.assigneeId
  );
  const [purposeId, setPurposeId] = useState<number | null>(
    task.purpose_id
  );
  const [sprintId, setSprintId] = useState<number | null>(
    task.sprint_id
  );
  const [dueDate, setDueDate] = useState<string | null>(
    feedback.proposedDueDate ?? task.dueDate
  );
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

  const submit = (event: FormEvent) => {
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
          purpose_id: purposeId ?? 0,
          sprint_id: sprintId ?? 0,
          dueDate: dueDate ?? '',
          note: note.trim(),
        },
        {
          onSuccess: () => {
            showToast('Task updated and resent successfully.', 'success');
            onCancel();
            onClose?.();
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
            showToast('Feedback rejected.', 'info');
            onCancel();
            onClose?.();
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
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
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
              onChange={(e) =>
                setAssigneeId(
                  e.target.value ? Number(e.target.value) : null
                )
              }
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
              onChange={(e) =>
                setPurposeId(
                  e.target.value ? Number(e.target.value) : null
                )
              }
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
              onChange={(e) =>
                setSprintId(
                  e.target.value ? Number(e.target.value) : null
                )
              }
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
        <span>
          {mode === 'resend' ? 'Note to member (optional)' : 'Note (optional)'}
        </span>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            mode === 'resend'
              ? 'Explain the changes made...'
              : 'Why the task stays as it is'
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
          disabled={
            pending ||
            (mode === 'resend' && (!title.trim() || !assigneeId))
          }
        >
          {pending
            ? 'Saving...'
            : mode === 'resend'
              ? 'Update and resend task'
              : 'Reject feedback'}
        </Button>
      </div>
    </form>
  );
}

