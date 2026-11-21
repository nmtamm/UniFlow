import { useNavigate } from 'react-router-dom';
import { Drawer } from '@/components/modals';
import { Button, EmptyState } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import type { AppNotification } from '@/types';
import { cn } from '@/utils/cn';
import { useMarkAllRead, useNotifications } from './useNotifications';
import { useProjectScope } from '@/hooks/useProjectScope';

export function NotificationsDrawer() {
  const { drawerOpen, setDrawerOpen, openModal } = useModals();
  const { isManager, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);
  const { data: notifications = [] } = useNotifications();
  const markAllRead = useMarkAllRead(user_id, Number(scope));
  const showToast = useToast();

  // Role confirmation is a manager task.
  const visible = notifications.filter((n) => isManager);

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
            </div>
          </div>
        </div>
      ))}
    </Drawer>
  );
}
