import { useState } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button } from '@/components/ui';
import type { CrawlRequest, CrawlResult, Platform, ProjectId, Role } from '@/types';
import { serverLogin, addTelegramBot } from '@/services/api/projects';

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

  async function onPrimary() {
    console.log('Selected platform:', request.platform);

    try {
      let returned_url: string | undefined;

      if (request.platform === 'Discord') {
        returned_url = await serverLogin('discord');
        if (returned_url) {
          window.location.href = returned_url;
        }
        else {
          console.error('No URL returned from Discord login');
        }
      }
      else if (request.platform === 'Telegram') {
        returned_url = await addTelegramBot();

        // Add token_payload to the returned URL for Telegram
        if (returned_url) {
          // Randomly generate a token payload of text every time the user clicks the "Connect Telegram" button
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

          // Close the modal after opening the Telegram URL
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
