import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { isCheckInConflict, reminderError } from '@/services/api/reminders';
import type { CheckInResponse, PendingCheckIn, ReminderChannel } from '@/types';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { nextReminderLabel } from './logic';
import { usePendingCheckIns, useRespondToCheckIn } from './useNotifications';

const CHANNEL_LABEL: Record<ReminderChannel, string> = {
  app: 'UniFlow',
  discord: 'Discord',
  telegram: 'Telegram',
};

/** "UniFlow and Discord" */
function deliveryLabel(channels: ReminderChannel[]): string | null {
  const names = channels.map((channel) => CHANNEL_LABEL[channel] ?? channel);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The reminder prompt. A member is asked whether they are working on the task; a manager
 * is told a task has been waiting for their review, which only reviewing it clears.
 */
export function CheckInModal({ onClose, taskId }: { onClose: () => void; taskId?: number }) {
  const { data: waiting = [], isLoading } = usePendingCheckIns();
  const respond = useRespondToCheckIn();
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projects } = useProjectScope(user_id);
  const showToast = useToast();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const pending: PendingCheckIn | undefined =
    waiting.find((item) => item.taskId === taskId) ?? waiting[0];
  // A review reminder is read-only here: only the assignee answers their own prompt.
  const isMine = pending?.audience === 'member' && pending?.memberId === user_id;
  const busy = respond.isPending;

  // The reminder can be answered from the chat bot while this prompt is open.
  useEffect(() => {
    if (!isLoading && taskId && !waiting.some((item) => item.taskId === taskId)) {
      onClose();
    }
  }, [isLoading, taskId, waiting, onClose]);

  const fail = (err: unknown, fallback: string) => {
    if (isCheckInConflict(err)) {
      showToast('This task already moved on.', 'info');
      onClose();
      return;
    }
    setError(reminderError(err, fallback));
  };

  const answer = (response: CheckInResponse) => {
    if (!pending || !isMine) return;
    setError(null);

    respond.mutate(
      { taskId: pending.taskId, response },
      {
        onSuccess: ({ taskStatus }) => {
          onClose();
          if (response === 'working') {
            showToast(
              taskStatus === 'on-going'
                ? `"${pending.task.title}" moved to On going.`
                : `"${pending.task.title}" stays ${TASK_STATUS_LABEL[taskStatus]}.`,
              'success',
            );
          } else {
            // Reaching the managers is record_block's job, and no repository implements
            // it yet, so promise only what actually happened.
            showToast('Answer recorded as blocked. The reminder will come back.', 'warn');
          }
        },
        onError: (err) => fail(err, 'Could not record your answer.'),
      },
    );
  };

  const reviewTask = () => {
    onClose();
    navigate('/tasks');
  };

  const project = pending ? projects.find((p) => p.id === pending.task.projectId) : undefined;
  const delivered = pending ? deliveryLabel(pending.deliveredTo) : null;
  const nextAt = pending ? nextReminderLabel(pending.nextReminderAt) : null;
  const isReview = pending?.audience === 'manager';

  return (
    <Modal
      open
      onClose={onClose}
      icon="alert"
      iconStyle="amber"
      accent="amber"
      maxWidth={540}
      title={isReview ? 'Task waiting for your review' : 'Task activity check-in'}
      badge={
        pending?.isResent ? (
          <Tag tone="red">Reminder {pending.attempt}×</Tag>
        ) : (
          <Tag tone="amber">{isReview ? 'Awaiting review' : 'No activity'}</Tag>
        )
      }
      footer={
        pending &&
        (isMine ? (
          /* The question shares the footer row with the buttons that answer it. */
          <>
            <p className="checkin-question">Are you working on this task?</p>
            <div className="checkin-actions">
              <Button variant="amber" onClick={() => answer('blocked')} disabled={busy}>
                No
              </Button>
              <Button variant="green" onClick={() => answer('working')} disabled={busy}>
                Yes
              </Button>
            </div>
          </>
        ) : isReview ? (
          <>
            <p className="checkin-question">Reviewing it is what clears this reminder.</p>
            <div className="checkin-actions">
              <Button onClick={onClose}>Later</Button>
              <Button variant="green" onClick={reviewTask}>
                Review task
              </Button>
            </div>
          </>
        ) : (
          <Button onClick={onClose}>Close preview</Button>
        ))
      }
    >
      {isLoading && <div className="text-muted">Loading…</div>}
      {!isLoading && !pending && (
        <EmptyState title="No reminders waiting">Nothing is waiting on you right now.</EmptyState>
      )}
      {pending && (
        <>
          {/* The backend composes the message, which differs per status and audience. */}
          <div className="callout callout-amber">{pending.content}</div>
          {/* The task itself: what the prompt interrupts the person about. */}
          <div className="checkin-task">
            <div className="row-between">
              <Tag tone={project?.tone ?? 'klein'}>{project?.name ?? pending.task.projectId}</Tag>
              <Tag tone="red">{pending.dueLabel}</Tag>
            </div>
            <div className="checkin-task-title">{pending.task.title}</div>
            <div className="text-muted whitespace-pre-line break-words" style={{ fontSize: 12 }}>
              {pending.task.description}
            </div>
            <div className="checkin-meta">
              {isReview
                ? `Submitted for review · assigned ${pending.assignedAgo}`
                : `Assigned ${pending.assignedAgo} · no activity since`}
              {delivered && ` · also sent through ${delivered}`}
            </div>
          </div>
          {pending.isResent && (
            <div className="checkin-resent">
              Reminder <strong>{pending.attempt}</strong> — the previous one went unanswered.
            </div>
          )}
          {/* There is no per-reminder snooze any more: the cadence is the project's. */}
          {nextAt && (
            <div className="checkin-meta">
              Left alone, this reminder comes back <strong>{nextAt}</strong>.
            </div>
          )}
          {error && (
            <div className="callout callout-red" role="alert">
              {error}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
