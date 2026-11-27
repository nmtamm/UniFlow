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
import { checkProjectExistence, clearTempTelegramGroups } from '@/services/api/projects';

export function DashboardPage() {
  const { isManager, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { label } = useProjectScope(user_id);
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
      console.log('Fetched Telegram group:', group);
      if (group === null) {
        console.error('Failed to fetch Telegram group data.');
        return;
      }

      // Check if the project already exists
      const exists = await checkProjectExistence(user_id, String(group.chat_id));

      if (exists) {
        // Remove the payload to prevent reopening on refresh.
        sessionStorage.removeItem('telegram_token_payload');

        // Clear temporary Telegram groups for the user
        await clearTempTelegramGroups(String(group.chat_id));

        alert('This project already exists for this Telegram group. Contact your manager if you need to make changes.');
        console.log('Project already exists for this Telegram group.');

        return;
      }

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

            }}
          />
        )}
      {
        showDiscordServerModal && (
          <ServerModal
            onClose={() => setShowDiscordServerModal(false)}
            onSelect={(server) => {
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
              {/* {isManager && <FetchMessagesButton />}
              {isManager && <AiSummaryButton />}
              <AlertsButton /> */}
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
