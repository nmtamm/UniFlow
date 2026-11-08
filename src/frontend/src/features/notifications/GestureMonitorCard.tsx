import { SidebarCard } from '@/components/layout';
import { Button, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useScopeMembers } from '@/hooks/useWorkspace';
import { usePendingCheckIn } from './useNotifications';

/** Sidebar card: team activity monitor for managers, own check-in for members. */
export function GestureMonitorCard() {
  const { isManager } = useRole();
  const { openModal } = useModals();
  const { data: pending } = usePendingCheckIn();
  const teamSize = useScopeMembers().length;

  const body = isManager
    ? `Monitors all ${teamSize} members and prompts if no response after assignment.`
    : pending
      ? `1 task ("${pending.task.title}") awaits your confirmation.`
      : 'No tasks are waiting for your check-in.';

  return (
    <SidebarCard
      title={isManager ? 'Team gesture monitor' : 'My activity check-in'}
      aside={
        <Tag tone={!isManager && pending ? 'amber' : 'green'} style={{ fontSize: 9.5 }}>
          {!isManager && pending ? 'Action needed' : 'Active'}
        </Tag>
      }
    >
      <div className="sidebar-card-body">{body}</div>
      <Button size="xs" block onClick={() => openModal({ id: 'checkIn' })}>
        {isManager ? 'Preview check-in prompt' : 'Confirm my task activity'}
      </Button>
    </SidebarCard>
  );
}
