import { useQueryClient } from '@tanstack/react-query';
import { Icon } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { queryKeys } from '@/services/api';
import type { AppNotification, InvitationStatus } from '@/types';
import { cn } from '@/utils/cn';
import { InvitationActions } from './InvitationActions';
import { inboxTime } from './logic';

interface InvitationCardProps {
  userId: number;
  projectId: number;
  id: number;
  status: InvitationStatus;
  message: string;
  createdAt: string;
  unread?: boolean;
}

export function InvitationCard({
  userId,
  projectId,
  id,
  status,
  message,
  createdAt,
  unread,
}: InvitationCardProps) {
  const client = useQueryClient();
  const { openModal } = useModals();
  const canOpen = status === 'pending';

  const open = async () => {
    // The inbox can hear of an invitation before the pop-up's own list does.
    const known = client.getQueryData<AppNotification[]>([...queryKeys.notifications, userId]);
    if (!known?.some((item) => item.id === id)) {
      await client.invalidateQueries({ queryKey: queryKeys.notifications });
    }
    openModal({ id: 'projectInvitations', notificationIds: [id] });
  };

  return (
    <div className={cn('invitation-card', unread && 'is-unread', canOpen && 'is-openable')}>
      <span className="invitation-icon">
        <Icon name="users" size={18} />
      </span>
      <div className="invitation-content">
        <div className="invitation-heading">
          {canOpen ? (
            <button type="button" className="invitation-open" onClick={() => void open()}>
              Project invitation
            </button>
          ) : (
            <strong>Project invitation</strong>
          )}
          <time dateTime={createdAt}>{inboxTime(createdAt)}</time>
          {unread && <span className="inbox-unread" aria-label="Unread" />}
        </div>
        <p>{message}</p>
        <InvitationActions userId={userId} projectId={projectId} id={id} status={status} />
      </div>
    </div>
  );
}
