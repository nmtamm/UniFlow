import { Button } from '@/components/ui';
import { useMarkInboxAllRead } from './useInbox';

/** Top-bar action on the Notifications screen. */
export function MarkInboxReadButton() {
  const { run, unread } = useMarkInboxAllRead();
  return (
    <Button size="sm" variant="ghost" icon="check" disabled={unread === 0} onClick={run}>
      Mark all as read
    </Button>
  );
}
