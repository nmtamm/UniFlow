import { Drawer } from '@/components/modals';
import { Button, EmptyState } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { cn } from '@/utils/cn';
import { inboxTime } from './logic';
import { InvitationCard } from './InvitationCard';
import { useMarkAllRead, useMyPendingCheckIns, useNotifications } from './useNotifications';

export function NotificationsDrawer() {
  const { drawerOpen, setDrawerOpen, openModal } = useModals();
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope, isAll } = useProjectScope(user_id);
  const { data: notifications = [] } = useNotifications();
  const checkIns = useMyPendingCheckIns();
  const unreadProjects = new Set(
    notifications
      .filter((n) => n.unread && (isAll || n.project_id === scope || n.invitationStatus))
      .map((n) => n.project_id)
      .filter((id): id is number => id !== null),
  );
  const markAllRead = useMarkAllRead(user_id, [...unreadProjects]);
  const showToast = useToast();

  const openCheckIn = (taskId: number) => {
    setDrawerOpen(false);
    openModal({ id: 'checkIn', taskId });
  };

  return (
    <Drawer
      open={drawerOpen}
      onClose={() => setDrawerOpen(false)}
      title="Notifications & prompts"
      subtitle="Check-ins & recent updates"
      actions={
        <Button
          size="xs"
          disabled={unreadProjects.size === 0 || markAllRead.isPending}
          onClick={() =>
            markAllRead.mutate(undefined, {
              onSuccess: () => showToast('All notifications marked as read.', 'info'),
            })
          }
        >
          Mark all read
        </Button>
      }
    >
      {checkIns.length === 0 && notifications.length === 0 && (
        <div style={{ padding: 16 }}>
          <EmptyState mascot="tori" size="md">
            You're all caught up.
          </EmptyState>
        </div>
      )}
      {checkIns.map((checkIn) => (
        <button
          key={checkIn.taskId}
          type="button"
          className="notif-item unread notif-item-action"
          onClick={() => openCheckIn(checkIn.taskId)}
        >
          {/* <span className={cn('notif-dot', checkIn.isResent && 'warn')} aria-hidden="true" /> */}
          <div style={{ flex: 1 }}>
            {/* <div className="notif-title">
              {checkIn.isResent ? 'Check-in reminder resent' : 'Inactivity check-in required'}
            </div> */}
            <div className="notif-body">{checkIn.content}</div>
            <div className="row-between" style={{ marginTop: 8 }}>
              <span className="notif-time">Assigned {checkIn.assignedAgo}</span>
              <span className="notif-time">Open check-in prompt</span>
            </div>
          </div>
        </button>
      ))}
      {notifications.map((n) =>
        n.invitationStatus ? (
          <InvitationCard
            key={n.id}
            userId={user_id}
            projectId={n.project_id} 
            id={n.id}
            status={n.invitationStatus}
            message={n.body}
            createdAt={n.time}
            unread={n.unread}
          />
        ) : (
          <div key={n.id} className={cn('notif-item', n.unread && 'unread')}>
            <span className={cn('notif-dot', n.type)} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <div className="notif-title">{n.title}</div>
              <div className="notif-body">{n.body}</div>
              <div className="row-between" style={{ marginTop: 8 }}>
                <span className="notif-time">{inboxTime(n.time)}</span>
              </div>
            </div>
          </div>
        ),
      )}
    </Drawer>
  );
}
