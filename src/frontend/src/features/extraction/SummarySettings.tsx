import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { ProjectId, SummarySettings } from '@/types';
import type { SummaryScreen } from './useSummaryScreen';

/** Top-bar button, managers only: opens the cooldown settings for the summarized project. */
export function SummarySettingsButton({ screen }: { screen: SummaryScreen }) {
  const { isManager } = useRole();
  const [open, setOpen] = useState(false);
  if (!isManager || !screen.project || !screen.settings) return null;
  return (
    <>
      <Button size="sm" variant="ghost" icon="sliders" onClick={() => setOpen(true)}>
        Summary settings
      </Button>
      {open && (
        <SummarySettingsModal
          projectId={screen.project.id}
          initial={screen.settings}
          // The REST contract keeps these thresholds as server env vars with no endpoint to write
          // them, so against the real backend they can only be shown, not edited.
          readOnly={screen.isLive}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function SummarySettingsModal({
  projectId,
  initial,
  readOnly,
  onClose,
}: {
  projectId: ProjectId;
  initial: SummarySettings;
  readOnly: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [cooldown, setCooldown] = useState(String(initial.cooldownMinutes));
  const [minMessages, setMinMessages] = useState(String(initial.minNewMessages));

  const save = useMutation({
    mutationFn: (settings: SummarySettings) =>
      api.extraction.updateSummarySettings(projectId, settings),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.summarySettings(projectId) });
      showToast('Summary settings saved.', 'success');
      onClose();
    },
  });

  const cooldownValue = Number(cooldown);
  const minMessagesValue = Number(minMessages);
  const cooldownError =
    cooldown === '' || !Number.isInteger(cooldownValue) || cooldownValue < 0
      ? 'Enter 0 or a whole number of minutes.'
      : null;
  const minMessagesError =
    minMessages === '' || !Number.isInteger(minMessagesValue) || minMessagesValue < 1
      ? 'Enter a whole number of 1 or more.'
      : null;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (readOnly || cooldownError || minMessagesError) return;
    save.mutate({ cooldownMinutes: cooldownValue, minNewMessages: minMessagesValue });
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon="sliders"
      maxWidth={420}
      title="Summary settings"
      footer={
        readOnly ? (
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="summary-settings-form"
              disabled={save.isPending || Boolean(cooldownError || minMessagesError)}
            >
              {save.isPending ? 'Saving…' : 'Save settings'}
            </Button>
          </>
        )
      }
    >
      <form id="summary-settings-form" className="settings-form" onSubmit={submit} noValidate>
        {readOnly && (
          <p className="settings-note">
            The server enforces these thresholds and answers <code>429</code> when a request arrives
            too early. Editing them from here needs a summary-settings endpoint, which the REST
            contract does not define yet.
          </p>
        )}
        <div className="settings-field">
          <label htmlFor="summary-cooldown">Cooldown between summaries</label>
          <div className="settings-input">
            <input
              id="summary-cooldown"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={cooldown}
              readOnly={readOnly}
              aria-invalid={Boolean(cooldownError)}
              aria-describedby={cooldownError ? 'summary-cooldown-error' : undefined}
              onChange={(e) => setCooldown(e.target.value)}
            />
            <span>minutes</span>
          </div>
          {cooldownError && (
            <p id="summary-cooldown-error" className="is-error">
              {cooldownError}
            </p>
          )}
        </div>

        <div className="settings-field">
          <label htmlFor="summary-min-messages">Minimum new messages</label>
          <div className="settings-input">
            <input
              id="summary-min-messages"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={minMessages}
              readOnly={readOnly}
              aria-invalid={Boolean(minMessagesError)}
              aria-describedby={minMessagesError ? 'summary-min-messages-error' : undefined}
              onChange={(e) => setMinMessages(e.target.value)}
            />
            <span>messages</span>
          </div>
          {minMessagesError && (
            <p id="summary-min-messages-error" className="is-error">
              {minMessagesError}
            </p>
          )}
        </div>

        {save.error && <div className="form-error">{save.error.message}</div>}
      </form>
    </Modal>
  );
}
