import { taskApiError, taskBoardContractEnabled } from '@/services/api/tasks';
import type { Task } from '@/types';
import { formatResourceLabel } from '@/utils/task';
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import {
  Avatar,
  Button,
  DateInput,
  EmptyState,
  Icon,
  Panel,
  type IconName,
  Tag,
} from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import {
  useMemberLookup,
  useMembers,
  useScopePurposes,
  useScopeSprints,
} from '@/hooks/useWorkspace';
import type { FeedbackReason, TaskFeedback, ManagedTask } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatLong, formatShort, today } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { FEEDBACK_STATUS, isManagerRole, REASON_LABEL } from './logic';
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
  projectId,
  boardTask,
  focusFeedbackId,
  onDelete,
  onClose,
}: {
  taskId: number;
  projectId?: number;
  boardTask?: Task;
  focusFeedbackId: number | null;
  onDelete?: (task: Task) => void;
  onClose?: () => void;
}) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projects } = useProjectScope(user_id);
  const { data, isLoading, error } = useTaskDetail(taskId, projectId);
  const detailProjectId = data?.task.projectId ?? projectId;
  const memberOf = useMemberLookup(detailProjectId);
  const { data: role } = useProjectRoles(user_id, detailProjectId ?? 0);
  const purposes = useScopePurposes(detailProjectId ?? 0);
  const sprints = useScopeSprints(detailProjectId ?? 0);
  if (isLoading) return <div className="text-muted">Loading…</div>;
  if (error || !data || (data.task.isPersonal && data.task.assigneeId !== user_id)) {
    return (
      <Panel>
        <EmptyState title="Task not found">
          {error?.message ?? 'This task no longer exists.'}
        </EmptyState>
      </Panel>
    );
  }

  const { feedback } = data;
  const task = {
    ...data.task,
    purpose:
      purposes.find(({ id }) => id === data.task.purpose_id)?.description ??
      boardTask?.purpose ??
      null,
    sprint: sprints.find(({ id }) => id === data.task.sprint_id)?.name ?? boardTask?.sprint ?? null,
  };
  const isManager = isManagerRole(role);
  const assignee = memberOf(task.assigneeId);
  const project = projects.find((p) => p.id === task.projectId);
  const dueSoon = task.dueDate !== null && diffDays(today(), task.dueDate) <= 1;

  return (
    <div className="manage-layout">
      <Panel className="manage-task">
        <div className="manage-tags flex flex-wrap items-center gap-2">
          {task.status && task.status !== 'pending-accept' ? (
            <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
          ) : (
            <Tag tone={task.memberReady ? 'green' : 'amber'}>
              {task.memberReady ? 'Accepted' : 'Waiting for the assignee'}
            </Tag>
          )}
          <Tag tone="ghost">{project?.name ?? task.projectId}</Tag>
          {isManager && !task.isPersonal && task.status === 'pending-accept' && onDelete && (
            <Button
              variant="red"
              size="xs"
              icon="trash"
              className="ml-auto"
              onClick={() =>
                onDelete(
                  boardTask ?? {
                    id: task.id,
                    title: task.title,
                    projectId: task.projectId,
                    description: task.description,
                    assigneeId: task.assigneeId,
                    status: task.status ?? 'pending-accept',
                    dueDate: task.dueDate ?? '',
                    purpose: task.purpose,
                    sprint: task.sprint,
                    isPersonal: task.isPersonal ?? false,
                    parentId: task.parentId ?? null,
                    childId: null,
                    resources: task.resources,
                    sprint_id: task.sprint_id ?? null,
                    purpose_id: task.purpose_id ?? null,
                  },
                )
              }
            >
              Delete task
            </Button>
          )}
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
          {task.parentId != null && (
            <div>
              <dt>Parent task</dt>
              <dd>{task.parentId}</dd>
            </div>
          )}
        </dl>

        {task.resources.length > 0 && (
          <div className="manage-links">
            <h3>Links</h3>
            <ul>
              {task.resources.map((url) => {
                const { label, isFile } = formatResourceLabel(url);
                return (
                  <li key={url}>
                    <a href={url} target="_blank" rel="noreferrer" title={url}>
                      <Icon name={isFile ? 'paperclip' : 'link'} size={13} />
                      {label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Panel>

      {task.status !== 'done' && (
        <div className="manage-aside">
          <TaskFeedbackSection
            task={task}
            feedback={feedback}
            isManager={isManager}
            user_id={user_id}
            unavailable={data.feedbackUnavailable}
            focusFeedbackId={focusFeedbackId}
            onClose={onClose}
          />
        </div>
      )}
    </div>
  );
}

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
  const feedbackTitleId = useId();
  const [expanded, setExpanded] = useState(!defaultCollapsed);
  const isAssignee = task.assigneeId === user_id;
  const myFeedback = feedback.filter((item) => item.fromId === user_id);
  const orderedFeedback = [...(isManager ? feedback : myFeedback)].sort((a, b) => b.id - a.id);
  const primaryFeedback =
    orderedFeedback.find((item) => item.id === focusFeedbackId) ??
    orderedFeedback.find((item) => item.status === 'open') ??
    orderedFeedback[0];
  const history = orderedFeedback.filter((item) => item.id !== primaryFeedback?.id);
  const hasOpen = myFeedback.some((item) => item.status === 'open');
  const canAccept = isAssignee && task.status === 'pending-accept';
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
    <section className="manage-feedback" aria-labelledby={feedbackTitleId}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          background: 'transparent',
          border: 0,
          padding: 0,
          cursor: 'pointer',
          textAlign: 'left',
          color: 'var(--ink)',
        }}
      >
        <h3 id={feedbackTitleId} style={{ margin: 0 }}>
          Feedback
        </h3>
        <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={16} />
      </button>
      {expanded && (
        <div style={{ marginTop: 10 }}>
          {unavailable && (
            <p role="status" className="text-muted">
              {taskBoardContractEnabled()
                ? 'Task feedback could not be loaded.'
                : 'Task feedback requires the Task Board API.'}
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
          {(canAccept || canSendFeedback) && (
            <div className="feedback-compose">
              <FeedbackComposer
                taskId={task.id}
                projectId={task.projectId}
                canSendFeedback={canSendFeedback}
                currentDue={task.dueDate}
                canAccept={canAccept}
                onClose={onClose}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const REASON_ICONS = {
  deadline: 'calendar',
  scope: 'layers',
  assignee: 'user',
  other: 'chat',
} as const satisfies Record<FeedbackReason, IconName>;

function FeedbackComposer({
  taskId,
  projectId,
  canSendFeedback,
  currentDue,
  canAccept,
  onClose,
}: {
  taskId: number;
  projectId: number;
  canSendFeedback: boolean;
  currentDue: string | null;
  canAccept: boolean;
  onClose?: () => void;
}) {
  const { sendFeedback, accept } = useInboxActions(projectId);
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

  if (!open || !canSendFeedback) {
    return (
      <>
        <div className="feedback-compose-actions">
          {canAccept && (
            <Button
              variant="primary"
              icon="check"
              size="sm"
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
          {canSendFeedback && (
            <Button variant="ghost" icon="chat" size="sm" onClick={() => setOpen(true)}>
              Send feedback
            </Button>
          )}
        </div>
        {accept.isError && (
          <p className="form-error" role="alert">
            {taskApiError(accept.error, 'Could not accept the task. Try again.')}
          </p>
        )}
      </>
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
  const isResent = feedback.status === 'resent';
  const canReply = task.status !== 'pending-accept';
  const canUpdateTask = task.status === 'pending-accept';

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
          {task.status !== 'pending-accept' ? (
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
      {canRespond && task.status !== 'pending-accept' && mode === 'reply' && (
        <FeedbackReplyForm
          feedback={feedback}
          onClose={() => setMode('idle')}
        />
      )}

      {/* Reject / Resend form */}
      {canRespond &&
        task.status === 'pending-accept' &&
        isOpen &&
        (mode === 'reject' || mode === 'resend') && (
          <AnswerForm
            feedback={feedback}
            task={task}
            mode={mode}
            onCancel={() => setMode('idle')}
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
