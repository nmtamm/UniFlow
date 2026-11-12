import { useState } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button } from '@/components/ui';
import type { CrawlRequest, CrawlResult, Platform, ProjectId, Role } from '@/types';
import { discordLogin, addTelegramBot } from '@/services/api/projects';
import { useSession } from "@/hooks/useSession";

interface AddProjectModalProps {
  onClose: () => void;
  /** Skip the crawl and go straight to role confirmation for an existing project. */
  confirmRolesFor?: ProjectId;
}

/** Connect a Discord or Telegram channel, crawl it, then confirm the detected roles. */
export function AddProjectModal({ onClose, confirmRolesFor }: AddProjectModalProps) {
  const [request, setRequest] = useState<CrawlRequest>({
    platform: 'Discord',
    name: 'CS300_Sprint2_Mobile',
    channel: '#sprint-2-planning',
    window: '7d',
  });
  const session = useSession();
  console.log('Session in AddProjectModal:', session);

  async function onPrimary() {
    console.log('Selected platform:', request.platform);
    const user_id = session?.session?.member.id;
    const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;

    try {
      let returned_url: string | undefined;

      if (request.platform === 'Discord') {


        // Remove the "u_" prefix from the user_id if it exists

        returned_url = await discordLogin(clean_user_id || '');
        if (returned_url) {
          window.location.href = returned_url;
        }
        else {
          console.error('No URL returned from Discord login');
        }
      }
      else if (request.platform === 'Telegram') {
        returned_url = await addTelegramBot(clean_user_id || '');

        if (returned_url) {
          const token_payload = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
          returned_url += `${token_payload}`;
          sessionStorage.setItem('telegram_token_payload', token_payload);
          console.log('Generated Telegram token payload:', token_payload);
          if (returned_url) {
            window.open(returned_url, '_blank');
          }
          else {
            console.error('No URL returned from Telegram login');
          }

          onClose();
        }
      }

    } catch (error) {
      console.error(`Error during ${request.platform} login:`, error);
    }
  }

  const platformButton = (platform: Platform, label: string) => (
    <Button
      variant={request.platform === platform ? 'primary' : 'ghost'}
      aria-pressed={request.platform === platform}
      onClick={() => setRequest((r) => ({ ...r, platform }))}
    >
      {label}
    </Button>
  );

  return (
    <Modal
      open
      onClose={onClose}
      icon="plus"
      iconStyle="solid"
      title={confirmRolesFor ? 'Confirm project roles' : 'Add project via Discord / Telegram'}
      subtitle="Crawl channel history & verify member roles upon completion"
      maxWidth={680}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="dark"
            onClick={onPrimary}

          >
            Connect Discord / Telegram →
          </Button>
        </>
      }
    >
      <div className="stack">
        <div>
          <span className="field-label">Source messaging platform</span>
          <div className="row">
            {platformButton('Discord', 'Discord Server')}
            {platformButton('Telegram', 'Telegram Group')}
          </div>
        </div>
      </div>
    </Modal>
  );
}
