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

/**
 * The project's own AI keys have run out of quota, so its AI limits went back to the
 * shared-quota defaults. Said as a dialog rather than a toast because it undoes a
 * decision the manager made by hand, and because the project's automations are now
 * running on a slower schedule than the one they chose.
 *
 * Opened by useAiQuotaWatch, never by a screen.
 */
export function AiLimitsResetModal({
  projectId,
  onClose,
}: {
  projectId: number;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  // The dialog can open on any page, so it names the project it is about. Read from
  // cache in the normal case; the subtitle simply says less if it is not there.
  const { data } = useProjectSettings(projectId);

  return (
    <Modal
      open
      onClose={onClose}
      icon="alertTriangle"
      iconStyle="amber"
      accent="amber"
      title="Your AI keys are out of quota"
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
          No key you added to this project has requests left, so UniFlow reset its AI limits to the
          defaults:
        </p>
        <ul className="ai-limits-reset-list">
          <li>
            Any of LLM cooldown, task suggestions and chat summaries that was set below{' '}
            {formatDuration(MIN_AUTOMATION_INTERVAL_MINUTES)} is now{' '}
            <strong>{formatDuration(AI_LIMIT_RESET_MINUTES)}</strong>. A cadence you had set above
            that is untouched.
          </li>
          <li>
            A run processes at most <strong>{MAX_MESSAGES_PER_LLM_RUN} messages</strong>.
          </li>
        </ul>
        <p>
          Task suggestions and chat summaries keep working on UniFlow's shared quota. Add a key with
          quota left, and this project can set its own limits again.
        </p>
      </div>
    </Modal>
  );
}
