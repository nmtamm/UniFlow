import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button, EmptyState, LoadingState } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import type { PendingCheckIn } from '@/types';
import { TASK_STATUS_LABEL, taskBoardSpotlightHref } from '@/utils/task';
import { usePendingCheckIns } from './useNotifications';
import { api, queryKeys } from '@/services/api';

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
      setMarkingRead(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled
      hideCloseButton
      className="checkin-modal"
      icon="alert"
      iconStyle="amber"
      footerAlign="end"
      maxWidth={540}
      title="Your reminders"
      badge={
        <span className="checkin-count">
          {reminders.length} {reminders.length === 1 ? 'task' : 'tasks'}
        </span>
      }
      footer={
        <form
          className="checkin-actions"
          onSubmit={(event) => {
            event.preventDefault();
            void openTasks();
          }}
        >
          <Button
            type="submit"
            variant="primary"
            size="sm"
            className="checkin-cta"
            disabled={markingRead}
          >
            {markingRead ? 'Opening tasks…' : 'View task'}
          </Button>
        </form>
      }
    >
      {isLoading && <LoadingState size="sm" title="Loading check-ins…" />}
      {markReadError && (
        <div className="form-error" role="alert">
          {markReadError}
        </div>
      )}
      {!isLoading && reminders.length === 0 && (
        <EmptyState title="No reminders waiting">
          No tasks in your current reminder window need attention right now.
        </EmptyState>
      )}
      {!isLoading && reminders.length > 0 && (
        <div className="checkin-list">
          {reminders.map((item: PendingCheckIn) => {
            const project = projects.find((p) => p.id === item.task.projectId);

            return (
              <div key={`${item.audience}-${item.taskId}`} className="checkin-task">
                <div className="checkin-task-head">
                  <div className="checkin-task-title">{item.task.title}</div>
                  <span className="checkin-task-due">{item.dueLabel}</span>
                </div>
                {item.task.description && (
                  <p className="checkin-task-desc">{item.task.description}</p>
                )}
                <div className="checkin-task-meta">
                  <span>{project?.name ?? `Project #${item.task.projectId}`}</span>
                  <span aria-hidden="true">·</span>
                  <span>{TASK_STATUS_LABEL[item.task.status]}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}