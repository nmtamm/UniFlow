import { Topbar } from '@/components/layout';
import { DashboardCalendar } from '@/features/calendar';
import { AiSummaryButton, FetchMessagesButton } from '@/features/extraction';
import { AlertsButton } from '@/features/notifications';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useEffect, useState } from 'react';
import { ServerModal } from '@/features/projects/ServerModal';
import { RoleModal } from '@/features/projects/RoleModal';

export function DashboardPage() {
  const { isManager, member } = useRole();
  const { label } = useProjectScope();
  const [showDiscordServerModal, setShowDiscordServerModal] = useState(false);
  const [discordServer, setDiscordServer] = useState<{
    id: string;
    name?: string;
  } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const status = params.get('add_bot');
    const serverId = params.get('server_id');

    if (status === 'success' && serverId) {
      const serverName = sessionStorage.getItem('serverName');
      setDiscordServer({
        id: serverId,
        name: serverName || 'Unknown Server',
      });

      // Clean up the URL.
      params.delete('add_bot');
      params.delete('server_id');

      window.history.replaceState(
        {},
        '',
        window.location.pathname +
        (params.toString() ? `?${params.toString()}` : '') +
        window.location.hash
      );
    }
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);

    if (url.searchParams.get('discord_callback') === 'success') {
      setShowDiscordServerModal(true);
      // Remove the marker to prevent reopening on refresh
      url.searchParams.delete('discord_callback');

      window.history.replaceState(
        {},
        '',
        url.pathname + url.search + url.hash
      );
    }
  }, []);

  return (
    <>
      {discordServer && (
        <RoleModal
          serverId={discordServer.id}
          serverName={discordServer.name || 'Unknown Server'}
          platform={"discord"}
          onClose={() => setDiscordServer(null)}
          onConfirm={(members, roles, usernames) => {
            console.log('Discord members:', members);
            console.log('Confirmed roles:', roles);
            console.log('Usernames mapping:', usernames);

            // Next: create the project using the selected members and roles.
          }}
        />
      )}
      {showDiscordServerModal && (
        <ServerModal
          onClose={() => setShowDiscordServerModal(false)}
          onSelect={(server) => {
            console.log('Selected Discord server:', server);

            setShowDiscordServerModal(false);
          }}
        />
      )}
      <div className="page">
        <Topbar
          title="Dashboard"
          subtitle={`Scope: ${label}`}
          badge={
            isManager
              ? { text: 'Manager view · All team tasks', tone: 'klein' }
              : { text: `Member view · My schedule (${member.name})`, tone: 'green' }
          }
          actions={
            <>
              {isManager && <FetchMessagesButton />}
              {isManager && <AiSummaryButton />}
              <AlertsButton />
            </>
          }
        />
        <div className="page-body">
          <DashboardCalendar />
        </div>
      </div>
    </>
  );
}
