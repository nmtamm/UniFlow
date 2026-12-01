import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useEffect, useState, type SubmitEvent } from 'react';
import { NavButtonItem } from '@/components/layout';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { ProjectId, SummaryProjectSettings } from '@/types';
import { useSummaryProjectSettings } from './useSummaryScreen';

const MIN_INTERVAL_MINUTES = 30;
const MAX_SQL_INT = 2_147_483_647;

function settingsErrorMessage(error: unknown, fallback: string) {
  const detail = isAxiosError<{ detail?: unknown }>(error) ? error.response?.data?.detail : null;
  return typeof detail === 'string' && detail.trim() ? detail : fallback;
}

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
  const { data, isFetchedAfterMount, isError, isFetching, error, refetch } =
    useSummaryProjectSettings(projectId, true);
  const [initial, setInitial] = useState<SummaryProjectSettings>();

  useEffect(() => {
    if (isFetchedAfterMount && !isError && data) setInitial((previous) => previous ?? data);
  }, [data, isError, isFetchedAfterMount]);

  if (!initial) {
    const readFailed = isFetchedAfterMount && isError && !isFetching;
    return (
      <Modal
        open
        onClose={onClose}
        icon="sliders"
        maxWidth={460}
        title="Summary settings"
        footer={
          readFailed && (
            <Button variant="primary" onClick={() => void refetch()}>
              Retry
            </Button>
          )
        }
      >
        {readFailed ? (
          <p role="alert" className="form-error">
            {settingsErrorMessage(error, 'Could not load summary settings. Try again.')}
          </p>
        ) : (
          <p role="status">Loading summary settings…</p>
        )}
      </Modal>
    );
  }

  return <SummarySettingsModal projectId={projectId} initial={initial} onClose={onClose} />;
}

function SummarySettingsModal({
  projectId,
  initial,
  onClose,
}: {
  projectId: ProjectId;
  initial: SummaryProjectSettings;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useToast();

  const [autoSummaryEnabled, setAutoSummaryEnabled] = useState(initial.autoSummaryEnabled);
  const [cooldown, setCooldown] = useState(String(initial.minTimeMinutes));
  const [minMessages, setMinMessages] = useState(String(initial.minMessages));

  const save = useMutation({
    mutationFn: (settings: Omit<SummaryProjectSettings, 'projectId'>) =>
      api.summary.updateSummarySettings(projectId, settings),
    // Send failures back to the form instead of pausing a save with the dialog locked.
    networkMode: 'always',
    onSuccess: async (saved) => {
      const queryKey = queryKeys.summarySettings(projectId);
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(queryKey, saved);
      showToast('Summary settings saved.', 'success');
      onClose();
    },
  });

  const cooldownValue = Number(cooldown);
  const minMessagesValue = Number(minMessages);
  const cooldownError =
    !Number.isInteger(cooldownValue) || cooldownValue < MIN_INTERVAL_MINUTES
      ? 'Enter at least 30 minutes as a whole number.'
      : cooldownValue > MAX_SQL_INT
        ? 'Enter no more than 2,147,483,647 minutes.'
        : null;
  const minMessagesError =
    !Number.isInteger(minMessagesValue) || minMessagesValue < 1
      ? 'Enter a whole number of 1 or more.'
      : minMessagesValue > MAX_SQL_INT
        ? 'Enter no more than 2,147,483,647 messages.'
        : null;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (save.isPending || cooldownError || minMessagesError) return;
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
      closeDisabled={save.isPending}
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
                ? 'UniFlow checks for new messages at this interval while the AI Summary screen is open.'
                : 'Summaries run only when you request them.'}
            </p>
          </div>
          <label className="settings-switch" aria-label="Toggle auto summary">
            <input
              type="checkbox"
              checked={autoSummaryEnabled}
              disabled={save.isPending}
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
              min={MIN_INTERVAL_MINUTES}
              max={MAX_SQL_INT}
              step={1}
              value={cooldown}
              disabled={save.isPending}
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
              max={MAX_SQL_INT}
              step={1}
              value={minMessages}
              disabled={save.isPending}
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

        {save.error && (
          <p role="alert" className="form-error">
            {settingsErrorMessage(save.error, 'Could not save summary settings. Try again.')}
          </p>
        )}
      </form>
    </Modal>
  );
}
