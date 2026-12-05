import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import type { PendingCheckIn, ReminderChannel } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE, taskBoardSpotlightHref } from '@/utils/task';
import { nextReminderLabel } from './logic';
import { usePendingCheckIns } from './useNotifications';
import { api, queryKeys } from '@/services/api';
// import { relative } from 'path';

const CHANNEL_LABEL: Record<ReminderChannel, string> = {
  app: 'UniFlow',
  discord: 'Discord',
  telegram: 'Telegram',
};

function deliveryLabel(channels: ReminderChannel[]): string | null {
  const names = channels.map((channel) => CHANNEL_LABEL[channel] ?? channel);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Read-only reminder modal showing all tasks in the user's current scope:
 * - members: `pending-accept`, `to-do` and `on-going` tasks
 * - managers: `in-review` tasks across managed projects
 */
export function CheckInModal({ onClose }: { onClose: () => void; taskId?: number }) {
  const { data: reminders = [], isLoading } = usePendingCheckIns();
  const { member, role } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projects, scope } = useProjectScope(user_id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [markingRead, setMarkingRead] = useState(false);
  const [markReadError, setMarkReadError] = useState<string | null>(null);

  const openTasks = async () => {
    setMarkingRead(true);
    setMarkReadError(null);
    try {
      await api.reminders.markRemindersRead(user_id, Number(scope));
      queryClient.setQueryData([...queryKeys.checkIn, role, user_id, scope], []);
      onClose();
      navigate(
        taskBoardSpotlightHref(
          reminders.map((item: PendingCheckIn) => item.taskId),
          'reminders',
        ),
      );
    } catch (error) {
      setMarkReadError(
        error instanceof Error ? error.message : 'Could not mark reminders as read.',
      );
    } finally {
      console.log('Marking read complete');
      setMarkingRead(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled
      hideCloseButton
      icon="alert"
      iconStyle="amber"
      accent="amber"
      maxWidth={600}
      title="Your reminders"
      badge={
        <Tag tone={reminders.length > 0 ? 'amber' : 'klein'}>
          {reminders.length} {reminders.length === 1 ? 'task' : 'tasks'}
        </Tag>
      }
      footer={
        <div className="checkin-actions">
          <Button variant="green" onClick={() => void openTasks()} disabled={markingRead}>
            {markingRead ? 'Opening tasks…' : 'View task'}
          </Button>
        </div>
      }
    >
      {isLoading && <div className="text-muted">Loading…</div>}
      {markReadError && <div className="form-error" role="alert">{markReadError}</div>}
      {!isLoading && reminders.length === 0 && (
        <EmptyState title="No reminders waiting">
          No tasks in your current reminder window need attention right now.
        </EmptyState>
      )}
      {!isLoading && reminders.length > 0 && (
        <div className="checkin-list">
          {reminders.map((item: PendingCheckIn) => {
            const project = projects.find((p) => p.id === item.task.projectId);
            // const delivered = deliveryLabel(item.deliveredTo);
            // const nextAt = nextReminderLabel(item.nextReminderAt);

            return (
              <div key={`${item.audience}-${item.taskId}`} className="checkin-task" style={{ marginBottom: 10 }}>
                <div className="row-between">
                  <Tag tone={project?.tone ?? 'klein'}>
                    {project?.name ?? `Project #${item.task.projectId}`}
                  </Tag>
                  <div className="row" style={{ gap: 6 }}>
                    <Tag tone={TASK_STATUS_TONE[item.task.status]}>
                      {TASK_STATUS_LABEL[item.task.status]}
                    </Tag>
                    <Tag tone="red">{item.dueLabel}</Tag>
                  </div>
                </div>
                <div className="checkin-task-title">{item.task.title}</div>
                {item.task.description && (
                  <div
                    className="text-muted whitespace-pre-line break-words"
                    style={{ fontSize: 12 }}
                  >
                    {item.task.description}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}