import { DRAWER_TOGGLE_ATTR } from '@/components/modals';
import { Button } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useMyPendingCheckIns, useUnreadCount } from './useNotifications';

export function AlertsButton() {
  const { drawerOpen, setDrawerOpen } = useModals();
  // Pending check-ins are prompts rather than stored notifications, so count them too.
  const unread = useUnreadCount() + useMyPendingCheckIns().length;
  return (
    <Button
      icon="bell"
      onClick={() => setDrawerOpen(!drawerOpen)}
      aria-expanded={drawerOpen}
      {...{ [DRAWER_TOGGLE_ATTR]: '' }}
    >
      Alerts
      {unread > 0 && (
        <span className="btn-badge" aria-label={`${unread} unread`}>
          {unread}
        </span>
      )}
    </Button>
  );
}
