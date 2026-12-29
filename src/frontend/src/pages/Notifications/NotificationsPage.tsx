import { Topbar } from '@/components/layout';
import { AlertsButton, MarkInboxReadButton, NotificationList } from '@/features/notifications';

export function NotificationsPage() {
  return (
    <div className="page">
      <Topbar
        title="Notifications"
        actions={
          <div className="row">
            <AlertsButton />
            <MarkInboxReadButton />
          </div>
        }
      />
      <div className="page-body narrow">
        <NotificationList />
      </div>
    </div>
  );
}
