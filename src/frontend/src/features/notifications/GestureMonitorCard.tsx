import { SidebarCard } from '@/components/layout';
import { Button, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
// import { ReminderSettingsButton } from './ReminderSettings';
import { useMyPendingCheckIns, useReviewCheckIns } from './useNotifications';

/**
 * Sidebar card: the reminders aimed at the signed-in person. A manager is reminded about
 * the tasks waiting for their review, on top of any task still assigned to them.
 */
export function GestureMonitorCard() {
  const { isManager, member } = useRole();
  const { isAll } = useProjectScope(member.id);
  const { openModal } = useModals();
  const mine = useMyPendingCheckIns();
  const toReview = useReviewCheckIns();

  if (isAll) return null;

  const actionNeeded = mine.length > 0;
  const next = mine[0] ?? toReview[0];

  const tasks = (count: number) => (count === 1 ? '1 task' : `${count} tasks`);
  const body = actionNeeded
    ? `${tasks(mine.length)} ("${mine[0].task.title}") awaits your confirmation.`
    : isManager && toReview.length > 0
      ? `${tasks(toReview.length)} ("${toReview[0].task.title}") has been waiting for your review.`
      : isManager
        ? 'Nothing is waiting on you: no unconfirmed task, no task to review.'
        : 'No tasks are waiting for your check-in.';

  return (
    <SidebarCard
      title={isManager ? 'Reminder monitor' : 'My activity check-in'}
      aside={
        <Tag
          tone={actionNeeded || toReview.length > 0 ? 'amber' : 'green'}
          style={{ fontSize: 9.5 }}
        >
          {actionNeeded ? 'Action needed' : toReview.length > 0 ? 'Review waiting' : 'Active'}
        </Tag>
      }
    >
      <div className="sidebar-card-body">{body}</div>
      <Button
        size="xs"
        block
        disabled={!next}
        onClick={() => openModal({ id: 'checkIn', taskId: next?.taskId })}
      >
        {actionNeeded
          ? 'Confirm my task activity'
          : toReview.length > 0
            ? 'Open review reminder'
            : 'No reminders waiting'}
      </Button>
      {/* <ReminderSettingsButton /> */}
    </SidebarCard>
  );
}
