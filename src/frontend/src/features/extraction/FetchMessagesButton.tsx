import { NavButtonItem } from '@/components/layout';
import { Button } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { useFetchMessages, useIsFetchingMessages } from './useExtraction';
import { useSession } from "@/hooks/useSession";
const TITLE = 'Low-cost instant raw message sync (0 AI tokens)';

function useFetchAction() {
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds, projects } = useProjectScope(clean_user_id || '');
  const fetchMessages = useFetchMessages();
  const busy = useIsFetchingMessages();
  const showToast = useToast();
  const run = () =>
    fetchMessages.mutate(projectIds, {
      onSuccess: (result) => {
        const sources = projects
          .filter((p) => projectIds.includes(p.id))
          .map((p) => `${p.platform} (${p.channel})`)
          .join(', ');
        showToast(
          `Fetched latest messages from ${sources} — raw sync complete (${result.buffered} msgs in buffer, 0 AI tokens used).`,
          'info',
        );
      },
    });
  return { run, busy };
}

export function FetchMessagesButton({
  placement = 'topbar',
}: {
  placement?: 'topbar' | 'sidebar';
}) {
  const { run, busy } = useFetchAction();
  const label = busy ? 'Fetching…' : 'Fetch messages';
  if (placement === 'sidebar') {
    return (
      <NavButtonItem
        icon="refresh"
        label={label}
        onClick={run}
        spinning={busy}
        disabled={busy}
        title={TITLE}
      />
    );
  }
  return (
    <Button icon="refresh" spinning={busy} disabled={busy} onClick={run} title={TITLE}>
      {label}
    </Button>
  );
}
