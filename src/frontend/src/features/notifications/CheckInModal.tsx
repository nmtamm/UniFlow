import { Modal } from '@/components/modals';
import { Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { CheckInResponse } from '@/types';
import { usePendingCheckIn, useRespondToCheckIn } from './useNotifications';

/** "Are you working on this?" prompt shown when an assignee has not reacted to a task. */
export function CheckInModal({ onClose }: { onClose: () => void }) {
  const { data: pending, isLoading } = usePendingCheckIn();
  const respond = useRespondToCheckIn();
  const memberOf = useMemberLookup();
  const { isManager, member } = useRole();
  const user_id = member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projects } = useProjectScope(clean_user_id || '');

  const showToast = useToast();

  const answer = (response: CheckInResponse) => {
    if (!pending) return;
    respond.mutate(
      { taskId: pending.task.id, response },
      {
        onSuccess: () => {
          onClose();
          if (response === 'working') {
            showToast(
              `Confirmed active! "${pending.task.title}" is now marked In progress.`,
              'success',
            );
          } else if (response === 'blocked') {
            showToast(
              'Manager notified that you are blocked on this task and need assistance.',
              'warn',
            );
          } else {
            showToast('Activity check-in snoozed for 30 minutes.', 'info');
          }
        },
      },
    );
  };

  const assignee = pending ? memberOf(pending.memberId) : undefined;
  const project = pending ? projects.find((p) => p.id === pending.task.projectId) : undefined;

  return (
    <Modal
      open
      onClose={onClose}
      icon="alert"
      iconStyle="amber"
      accent="amber"
      maxWidth={540}
      title="Task activity check-in"
      badge={<Tag tone="amber">No gesture detected</Tag>}
      subtitle="UniFlow detected no response or status update since this task was assigned"
      footerAlign="end"
      footer={
        pending && (
          <>
            <Button onClick={() => answer('snooze')} disabled={respond.isPending}>
              Snooze 30m
            </Button>
            <Button variant="amber" onClick={() => answer('blocked')} disabled={respond.isPending}>
              I'm blocked / need help
            </Button>
            <Button variant="green" onClick={() => answer('working')} disabled={respond.isPending}>
              ✓ Yes, I'm working on it
            </Button>
          </>
        )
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
          <div className="callout callout-amber">
            {isManager && assignee ? (
              <>
                Preview of the prompt <strong>{assignee.name}</strong> sees. They were assigned the
                task below <strong>{pending.assignedAgo}</strong> and haven't interacted with it
                yet.
              </>
            ) : (
              <>
                Hi <strong>{assignee?.name}</strong>, you were assigned the task below{' '}
                <strong>{pending.assignedAgo}</strong>, and UniFlow's activity tracker hasn't
                detected any interaction or status change yet. Are you currently working on this
                task?
              </>
            )}
          </div>
          <div className="checkin-task">
            <div className="row-between">
              <Tag tone={project?.tone ?? 'klein'}>{project?.name ?? pending.task.projectId}</Tag>
              <Tag tone="red">{pending.dueLabel}</Tag>
            </div>
            <div className="checkin-task-title">{pending.task.title}</div>
            <div className="text-muted whitespace-pre-line break-words" style={{ fontSize: 12 }}>
              {pending.task.description}
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
