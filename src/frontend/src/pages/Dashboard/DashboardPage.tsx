import { Topbar } from '@/components/layout';
import { DashboardCalendar } from '@/features/calendar';
import { AiSummaryButton, FetchMessagesButton } from '@/features/extraction';
import { AlertsButton } from '@/features/notifications';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useEffect, useState, useRef } from 'react';
import { ServerModal } from '@/features/projects/ServerModal';
import { DiscordRoleModal } from '@/features/projects/DiscordRoleModal';
import { telegramGroup } from '@/services/api/projects';
import { TelegramRoleModal } from '@/features/projects/TelegramRoleModal';
import type { SocialAccount } from '@/types';

export function DashboardPage() {
  const { isManager, member } = useRole();
  const user_id = member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { label } = useProjectScope(clean_user_id || '');
  const [showDiscordServerModal, setShowDiscordServerModal] = useState(false);
  const [showTelegramRoleModal, setShowTelegramRoleModal] = useState(false);
  const [discordServer, setDiscordServer] = useState<{
    id: string;
    name?: string;
  } | null>(null);
  const [telegramGroupData, setTelegramGroupData] = useState<{
    id: string;
    name: string;
    members: SocialAccount[];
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


  const isFetchingTelegram = useRef(false);

  async function fetchTelegramGroup(payload: string) {
    if (isFetchingTelegram.current) return;

    isFetchingTelegram.current = true;

    try {
      const group = await telegramGroup(payload);

      if (group === null) {
        console.error('Failed to fetch Telegram group data.');
        return;
      }

      console.log('Telegram group fetched:', group);

      setTelegramGroupData({
        id: group.chat_id || '',
        name: group.chat_name || '',
        members: group.members || [],
      });

      setShowTelegramRoleModal(true);

      // Remove payload only after successful retrieval
      sessionStorage.removeItem('telegram_token_payload');

    } catch (error) {
      console.error('Error fetching Telegram group:', error);
    } finally {
      isFetchingTelegram.current = false;
    }
  }

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;

      const payload = sessionStorage.getItem('telegram_token_payload');

      if (payload) {
        fetchTelegramGroup(payload);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Also check immediately in case the dashboard is already visible
    handleVisibilityChange();

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <>
      {
        discordServer && (
          <DiscordRoleModal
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
      {
        showDiscordServerModal && (
          <ServerModal
            onClose={() => setShowDiscordServerModal(false)}
            onSelect={(server) => {
              console.log('Selected Discord server:', server);

              setShowDiscordServerModal(false);
            }}
          />
        )
      }
      {showTelegramRoleModal && (
        <TelegramRoleModal
          serverId={telegramGroupData?.id || ''}
          serverName={telegramGroupData?.name || ''}
          members={telegramGroupData?.members || []}
          platform="telegram"
          onClose={() => setShowTelegramRoleModal(false)}
          onConfirm={(members, roles, usernames) => {
            console.log('Telegram members:', members);
            console.log('Confirmed roles:', roles);
            console.log('Usernames mapping:', usernames);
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
