import { SidebarCard } from '@/components/layout';
import { Button, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useScopeMembers } from '@/hooks/useWorkspace';
import { useMyPendingCheckIns, usePendingCheckIns } from './useNotifications';

/** Sidebar card: team activity monitor for managers, own check-in for members. */
export function GestureMonitorCard() {
  const { isManager } = useRole();
  const { openModal } = useModals();
  const { data: waiting = [] } = usePendingCheckIns();
  const mine = useMyPendingCheckIns();
  const teamSize = useScopeMembers().length;

  // A manager also sees their team's reminders; only their own ones are theirs to answer.
  const unanswered = isManager ? new Set(waiting.map((item) => item.memberId)).size : mine.length;
  const actionNeeded = mine.length > 0;

  const body = isManager
    ? unanswered > 0
      ? `${unanswered} of ${teamSize} members have not responded since their task was assigned.`
      : `Monitors all ${teamSize} members and prompts if no response after assignment.`
    : mine.length > 0
      ? `${mine.length === 1 ? '1 task' : `${mine.length} tasks`} ("${mine[0].task.title}") awaits your confirmation.`
      : 'No tasks are waiting for your check-in.';

  const openPrompt = () =>
    openModal({ id: 'checkIn', reminderId: (mine[0] ?? waiting[0])?.reminderId });

  return (
    <SidebarCard
      title={isManager ? 'Team gesture monitor' : 'My activity check-in'}
      aside={
        <Tag
          tone={actionNeeded || (isManager && unanswered > 0) ? 'amber' : 'green'}
          style={{ fontSize: 9.5 }}
        >
          {actionNeeded ? 'Action needed' : 'Active'}
        </Tag>
      }
    >
      <div className="sidebar-card-body">{body}</div>
      <Button size="xs" block onClick={openPrompt}>
        {isManager && !actionNeeded ? 'Preview check-in prompt' : 'Confirm my task activity'}
      </Button>
    </SidebarCard>
  );
}
