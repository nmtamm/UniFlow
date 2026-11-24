import { useEffect, useState } from 'react';
import { Modal } from '@/components/modals';
import { Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup } from '@/hooks/useWorkspace';
import { isCheckInConflict, reminderError } from '@/services/api/reminders';
import type { CheckInResponse, PendingCheckIn, ReminderChannel } from '@/types';
import { usePendingCheckIns, useRespondToCheckIn, useSnoozeCheckIn } from './useNotifications';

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

/** "Are you working on this?" prompt shown when an assignee has not reacted to a task. */
export function CheckInModal({
  onClose,
  reminderId,
}: {
  onClose: () => void;
  reminderId?: number;
}) {
  const { data: waiting = [], isLoading } = usePendingCheckIns();
  const respond = useRespondToCheckIn();
  const snooze = useSnoozeCheckIn();
  const memberOf = useMemberLookup();
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projects } = useProjectScope(user_id);
  const showToast = useToast();
  const [error, setError] = useState<string | null>(null);

  const pending: PendingCheckIn | undefined =
    waiting.find((item) => item.reminderId === reminderId) ?? waiting[0];
  // A manager's team view is read-only: only the assignee may answer their own reminder.
  const isMine = pending?.memberId === user_id;
  const busy = respond.isPending || snooze.isPending;

  // The reminder can be answered from the chat bot while this prompt is open.
  useEffect(() => {
    if (!isLoading && reminderId && !waiting.some((item) => item.reminderId === reminderId)) {
      onClose();
    }
  }, [isLoading, reminderId, waiting, onClose]);

  const fail = (err: unknown, fallback: string) => {
    if (isCheckInConflict(err)) {
      showToast('This reminder was already answered elsewhere.', 'info');
      onClose();
      return;
    }
    setError(reminderError(err, fallback));
  };

  const answer = (response: CheckInResponse) => {
    if (!pending || !isMine) return;
    setError(null);
    if (response === 'snooze') {
      snooze.mutate(
        { reminderId: pending.reminderId },
        {
          onSuccess: () => {
            onClose();
            showToast('Snoozed for 30 minutes.', 'info');
          },
          onError: (err) => fail(err, 'Could not snooze this reminder.'),
        },
      );
      return;
    }

    respond.mutate(
      { reminderId: pending.reminderId, response },
      {
        onSuccess: ({ taskStatus }) => {
          onClose();
          if (response === 'working') {
            showToast(
              taskStatus === 'on-going'
                ? `"${pending.task.title}" moved to On going.`
                : `"${pending.task.title}" stays ${taskStatus}.`,
              'success',
            );
          } else {
            // The answer is stored; nothing notifies the manager yet, so don't claim it does.
            showToast('Answer recorded as blocked.', 'warn');
          }
        },
        onError: (err) => fail(err, 'Could not record your answer.'),
      },
    );
  };

  const assignee = pending ? memberOf(pending.memberId) : undefined;
  const project = pending ? projects.find((p) => p.id === pending.task.projectId) : undefined;
  const delivered = pending ? deliveryLabel(pending.deliveredTo) : null;

  return (
    <Modal
      open
      onClose={onClose}
      icon="alert"
      iconStyle="amber"
      accent="amber"
      maxWidth={540}
      title="Task activity check-in"
      badge={
        pending?.isResent ? (
          <Tag tone="red">Reminder {pending.attempt}×</Tag>
        ) : (
          <Tag tone="amber">No activity</Tag>
        )
      }
      footer={
        pending &&
        (isMine ? (
          /* The question shares the footer row with the buttons that answer it. */
          <>
            <p className="checkin-question">Are you working on this task?</p>
            <div className="checkin-actions">
              <Button onClick={() => answer('snooze')} disabled={busy}>
                Snooze 30m
              </Button>
              <Button variant="amber" onClick={() => answer('blocked')} disabled={busy}>
                No
              </Button>
              <Button variant="green" onClick={() => answer('working')} disabled={busy}>
                Yes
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
        <EmptyState title="No check-ins waiting">
          Every assigned task has had activity since it was assigned.
        </EmptyState>
      )}
      {pending && (
        <>
          {!isMine && assignee && (
            <div className="callout callout-amber">
              Preview of the prompt <strong>{assignee.name}</strong> sees. Only they can answer it.
            </div>
          )}
          {/* The task comes first: it is what the prompt interrupts the member about. */}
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
              Assigned {pending.assignedAgo} · no activity since
              {delivered && ` · also sent through ${delivered}`}
            </div>
          </div>
          {pending.isResent && (
            <div className="checkin-resent">
              Reminder <strong>{pending.attempt}</strong> — the previous one went unanswered.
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
