import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { NavButtonItem } from '@/components/layout';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { ProjectId, SummaryProjectSettings, SummarySettings } from '@/types';
import { useSummaryProjectSettings } from './useSummaryScreen';

/** Sidebar action for configuring summaries in the active project. */
export function SummarySettingsButton({ projectId }: { projectId: ProjectId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <NavButtonItem label="Summary settings" icon="sliders" onClick={() => setOpen(true)} />
      {open && <ProjectSummarySettings projectId={projectId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ProjectSummarySettings({
  projectId,
  onClose,
}: {
  projectId: ProjectId;
  onClose: () => void;
}) {
  const { projectSettings, settings, isLoading } = useSummaryProjectSettings(projectId);

  if (isLoading) {
    return (
      <Modal open onClose={onClose} icon="sliders" maxWidth={460} title="Summary settings">
        <p role="status">Loading summary settings…</p>
      </Modal>
    );
  }

  return (
    <SummarySettingsModal
      projectId={projectId}
      initial={projectSettings}
      fallbackSettings={settings}
      onClose={onClose}
    />
  );
}

function SummarySettingsModal({
  projectId,
  initial,
  fallbackSettings,
  onClose,
}: {
  projectId: ProjectId;
  initial?: SummaryProjectSettings;
  fallbackSettings?: SummarySettings;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useToast();

  const [autoSummaryEnabled, setAutoSummaryEnabled] = useState(
    initial?.autoSummaryEnabled ?? false,
  );
  const [cooldown, setCooldown] = useState(
    String(initial?.minTimeMinutes ?? fallbackSettings?.cooldownMinutes ?? 30),
  );
  const [minMessages, setMinMessages] = useState(
    String(initial?.minMessages ?? fallbackSettings?.minNewMessages ?? 10),
  );

  const save = useMutation({
    mutationFn: (settings: Partial<SummaryProjectSettings>) =>
      api.summary.updateSummarySettings(projectId, settings),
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
    if (cooldownError || minMessagesError) return;
    save.mutate({
      autoSummaryEnabled,
      minTimeMinutes: cooldownValue,
      minMessages: minMessagesValue,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon="sliders"
      maxWidth={460}
      title="Summary settings"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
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
      }
    >
      <form id="summary-settings-form" className="settings-form" onSubmit={submit} noValidate>
        {/* Toggle Switch for Auto-summarization */}
        <div className="settings-switch-wrapper">
          <div className="settings-switch-info">
            <h4>Auto-summarize</h4>
            <p>
              {autoSummaryEnabled
                ? 'Summaries run automatically when the time and message requirements are met.'
                : 'Summaries run only when you request them.'}
            </p>
          </div>
          <label className="settings-switch" aria-label="Toggle auto summary">
            <input
              type="checkbox"
              checked={autoSummaryEnabled}
              onChange={(e) => setAutoSummaryEnabled(e.target.checked)}
            />
            <span className="settings-switch-slider"></span>
          </label>
        </div>

        <div className="settings-field">
          <label htmlFor="summary-cooldown">Minimum time between summaries</label>
          <div className="settings-input">
            <input
              id="summary-cooldown"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={cooldown}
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
