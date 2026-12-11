import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import {
  AI_LIMIT_RESET_MINUTES,
  MAX_MESSAGES_PER_LLM_RUN,
  MIN_AUTOMATION_INTERVAL_MINUTES,
  formatDuration,
} from './logic';
import { useProjectSettings } from './useProjectSettings';
import { useSession } from "@/hooks/useSession";
/** Explains the settings reset reported by the project key watcher. */
export function AiLimitsResetModal({
  projectId,
  onClose,
}: {
  projectId: number;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }
  // The dialog can open on any page, so it names the project it is about. Read from
  // cache in the normal case; the subtitle simply says less if it is not there.
  const { data } = useProjectSettings(userId, projectId);

  return (
    <Modal
      open
      onClose={onClose}
      icon="alertTriangle"
      iconStyle="amber"
      accent="amber"
      title="Your AI limits were reset"
      subtitle={`${data?.name ?? 'This project'} is back on UniFlow's shared AI quota`}
      maxWidth={520}
      footer={
        <>
          <Button onClick={onClose}>Dismiss</Button>
          <Button
            variant="primary"
            icon="key"
            onClick={() => {
              onClose();
              void navigate('/project-settings');
            }}
          >
            Review AI keys
          </Button>
        </>
      }
    >
      <div className="stack">
        <p>
          The project’s keys could no longer handle its AI requests, so UniFlow restored shared AI
          limits.
        </p>
        <ul className="ai-limits-reset-list">
          <li>
            Task suggestion and chat summary intervals below{' '}
            {formatDuration(MIN_AUTOMATION_INTERVAL_MINUTES)} reset to{' '}
            <strong>{formatDuration(AI_LIMIT_RESET_MINUTES)}</strong>.
          </li>
          <li>
            A cooldown below {formatDuration(MIN_AUTOMATION_INTERVAL_MINUTES)} resets to{' '}
            {formatDuration(AI_LIMIT_RESET_MINUTES)} or the shortest enabled interval, whichever is
            shorter.
          </li>
          <li>
            A run processes at most <strong>{MAX_MESSAGES_PER_LLM_RUN} messages</strong>.
          </li>
        </ul>
        <p>Add an available Gemini key to enable shorter schedules again.</p>
      </div>
    </Modal>
  );
}
