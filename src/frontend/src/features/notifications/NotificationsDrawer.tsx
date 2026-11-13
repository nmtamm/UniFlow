import { useNavigate } from 'react-router-dom';
import { Drawer } from '@/components/modals';
import { Button, EmptyState } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import type { AppNotification } from '@/types';
import { cn } from '@/utils/cn';
import { useMarkAllRead, useNotifications } from './useNotifications';

export function NotificationsDrawer() {
  const { drawerOpen, setDrawerOpen, openModal } = useModals();
  const { isManager } = useRole();
  const { data: notifications = [] } = useNotifications();
  const markAllRead = useMarkAllRead();
  const showToast = useToast();
  const navigate = useNavigate();

  // Role confirmation is a manager task.
  const visible = notifications.filter((n) => isManager || n.action.kind !== 'confirm-roles');

  const runAction = (notification: AppNotification) => {
    setDrawerOpen(false);
    const { action } = notification;
    if (action.kind === 'check-in') openModal({ id: 'checkIn' });
    else if (action.kind === 'confirm-roles')
      openModal({ id: 'addProject', confirmRolesFor: action.projectId });
    else navigate(action.to);
  };

  return (
    <Drawer
      open={drawerOpen}
      onClose={() => setDrawerOpen(false)}
      title="Notifications & prompts"
      subtitle="Gesture tracking, role confirmations & rework alerts"
      actions={
        <Button
          size="xs"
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
      {visible.length === 0 && (
        <div style={{ padding: 16 }}>
          <EmptyState>You're all caught up.</EmptyState>
        </div>
      )}
      {visible.map((n) => (
        <div key={n.id} className={cn('notif-item', n.unread && 'unread')}>
          <span className={cn('notif-dot', n.type)} aria-hidden="true" />
          <div style={{ flex: 1 }}>
            <div className="notif-title">{n.title}</div>
            <div className="notif-body">{n.body}</div>
            <div className="row-between" style={{ marginTop: 8 }}>
              <span className="notif-time">{n.time}</span>
              <Button size="xs" onClick={() => runAction(n)}>
                {n.action.label}
              </Button>
            </div>
          </div>
        </div>
      ))}
    </Drawer>
  );
}
