import { Topbar } from '@/components/layout';
import { MarkInboxReadButton, NotificationList } from '@/features/notifications';

export function NotificationsPage() {
  return (
    <div className="page">
      <Topbar title="Notifications" actions={<MarkInboxReadButton />} />
      <div className="page-body narrow">
        <NotificationList />
      </div>
    </div>
  );
}
