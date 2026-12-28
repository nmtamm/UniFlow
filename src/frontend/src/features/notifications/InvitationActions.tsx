import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Tag } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { InvitationStatus } from '@/types';

export function InvitationActions({
  userId,
  projectId,
  id,
  status,
  primaryLast,
}: {
  userId: number;
  projectId: number;
  id: number;
  status: InvitationStatus;
  /** For buttons on the right edge, where the primary one sits outermost. */
  primaryLast?: boolean;
}) {
  const client = useQueryClient();
  const showToast = useToast();
  const respond = useMutation({
    mutationFn: (decision: 'accept' | 'decline') =>
      api.notifications.respondToInvitation(userId, projectId, decision),
    onSuccess: (result) => {
      if (result === 'accepted') {
        void client.invalidateQueries({ queryKey: queryKeys.projects });
        void client.invalidateQueries({ queryKey: queryKeys.members });
        showToast('You joined the project.', 'success');
      } else {
        showToast('Invitation declined.', 'info');
      }
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.inbox }),
        client.invalidateQueries({ queryKey: queryKeys.notifications }),
      ]);
    },
  });

  if (status !== 'pending') {
    return (
      <Tag className="invitation-result" tone={status === 'accepted' ? 'green' : 'ghost'}>
        {status === 'accepted' ? 'Accepted' : 'Declined'}
      </Tag>
    );
  }
  const accept = (
    <Button
      size="sm"
      icon="check"
      variant="primary"
      disabled={respond.isPending}
      onClick={() => respond.mutate('accept')}
    >
      Accept
    </Button>
  );
  const decline = (
    <Button
      size="sm"
      variant="ghost"
      disabled={respond.isPending}
      onClick={() => respond.mutate('decline')}
    >
      Decline
    </Button>
  );
  return (
    <div className="invitation-actions">
      {primaryLast ? decline : accept}
      {primaryLast ? accept : decline}
      {respond.isError && (
        <span role="alert">Could not respond to this invitation. Try again.</span>
      )}
    </div>
  );
}
