import { useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Button } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { settingsError } from '@/services/api/projectSettings';
import type { Project, ProjectSettings } from '@/types';
import { CountField, DurationField, SettingsField } from './DurationField';
import { RuleCard } from './RuleCard';
import { SettingCard } from './SettingCard';
import { TeamSection } from './TeamSection';
import {
  MAX_MESSAGES_PER_RUN,
  MIN_EXTRACT_INTERVAL_MINUTES,
  MIN_REMINDER_INTERVAL_MINUTES,
  MIN_SUMMARY_INTERVAL_MINUTES,
  PROJECT_NAME_MAX,
  changedFields,
  validateProjectSettings,
  type EditableProjectSettings,
} from './logic';
import { useProjectSettings, useSaveProjectSettings } from './useProjectSettings';

const toDraft = (settings: ProjectSettings): EditableProjectSettings => ({
  name: settings.name,
  autoExtractEnabled: settings.autoExtractEnabled,
  extractIntervalMinutes: settings.extractIntervalMinutes,
  autoSummaryEnabled: settings.autoSummaryEnabled,
  summaryIntervalMinutes: settings.summaryIntervalMinutes,
  summaryMaxMessages: settings.summaryMaxMessages,
  reminderIntervalMinutes: settings.reminderIntervalMinutes,
});

/** Everything a manager can change about one project, in one column. */
export function ProjectSettingsScreen({
  projectId,
  previewProject,
}: {
  projectId: number;
  previewProject?: Project;
}) {
  const { data, isPending, isError, error, refetch, isFetching } = useProjectSettings(
    projectId,
    previewProject,
  );

  if (isPending) {
    return (
      <p role="status" className="setting-hint">
        Loading project settings…
      </p>
    );
  }

  if (isError || !data) {
    return (
      <div className="settings-failure">
        <p className="setting-error" role="alert">
          {settingsError(error, 'Could not load this project’s settings.')}
        </p>
        <Button variant="primary" disabled={isFetching} onClick={() => void refetch()}>
          {isFetching ? 'Retrying…' : 'Try again'}
        </Button>
      </div>
    );
  }

  return (
    <Tooltip.Provider delayDuration={180}>
      <SettingsForm key={projectId} settings={data} preview={Boolean(previewProject)} />
    </Tooltip.Provider>
  );
}

function SettingsForm({ settings, preview }: { settings: ProjectSettings; preview: boolean }) {
  const save = useSaveProjectSettings(settings.projectId);
  const showToast = useToast();
  const [draft, setDraft] = useState<EditableProjectSettings>(() => toDraft(settings));
  const [failure, setFailure] = useState<string | null>(null);

  const saved = toDraft(settings);
  const errors = validateProjectSettings(draft);
  const changes = changedFields(saved, draft);
  const changeCount = Object.keys(changes).length;
  const blocked = Object.keys(errors).length > 0;
  const busy = save.isPending;

  const update = <K extends keyof EditableProjectSettings>(
    field: K,
    value: EditableProjectSettings[K],
  ) => {
    setDraft((previous) => ({ ...previous, [field]: value }));
    setFailure(null);
  };

  const submit = () => {
    if (blocked || changeCount === 0 || busy) return;
    save.mutate(changes, {
      onSuccess: (next) => {
        setFailure(null);
        setDraft(toDraft(next));
        showToast('Settings saved.', 'success');
      },
      onError: (error) =>
        setFailure(settingsError(error, 'Could not save these settings. Try again.')),
    });
  };

  return (
    <div className="settings-column">
      {preview && (
        <p className="settings-preview">
          Preview mode uses a sample team. Changes apply in this preview until you reload.
        </p>
      )}
      <SettingCard
        title="Project details"
        help={[
          `The project name appears in the project switcher. Use 1–${PROJECT_NAME_MAX} characters.`,
          'Chat source shows the Discord or Telegram channel connected to this project.',
        ]}
      >
        <div className="settings-fields">
          <SettingsField id="project-name" label="Project name" error={errors.name}>
            <input
              id="project-name"
              type="text"
              value={draft.name}
              disabled={busy}
              maxLength={PROJECT_NAME_MAX + 10}
              aria-invalid={Boolean(errors.name) || undefined}
              aria-describedby={errors.name ? 'project-name-error' : undefined}
              onChange={(event) => update('name', event.target.value)}
            />
          </SettingsField>
          <dl className="project-settings-source">
            <dt className="setting-label">Chat source</dt>
            <dd className="project-settings-channel">
              {settings.channel ? (
                <>
                  <span className="project-platform">{settings.platform}</span>
                  <span>{settings.channel}</span>
                </>
              ) : (
                <span>
                  {settings.platform}{' '}
                  {preview ? 'channel details unavailable' : 'channel not connected'}
                </span>
              )}
            </dd>
          </dl>
        </div>
      </SettingCard>

      <SettingCard
        title="Automation"
        help={[
          'Set how UniFlow suggests tasks, summarizes chats, and sends reminders.',
          'Select Save changes to apply your settings.',
        ]}
      >
        <RuleCard
          id="auto-extract"
          title="Task suggestions"
          help={[
            'When on, UniFlow scans new messages from the connected chat and suggests tasks for review.',
            `Set how often UniFlow checks for messages. The minimum is ${MIN_EXTRACT_INTERVAL_MINUTES} minutes.`,
          ]}
          enabled={draft.autoExtractEnabled}
          onToggle={(value) => update('autoExtractEnabled', value)}
          disabled={busy}
        >
          <DurationField
            id="extract-interval"
            label="Check for new messages every"
            minutes={draft.extractIntervalMinutes}
            onChange={(value) => update('extractIntervalMinutes', value)}
            disabled={busy || !draft.autoExtractEnabled}
            error={errors.extractIntervalMinutes}
          />
        </RuleCard>

        <RuleCard
          id="auto-summary"
          title="Chat summaries"
          help={[
            'When on, UniFlow checks for new messages to summarize.',
            `Set the check interval to at least ${MIN_SUMMARY_INTERVAL_MINUTES} minutes.`,
            `Choose how many new messages a summary can use per run. Enter 1–${MAX_MESSAGES_PER_RUN}.`,
          ]}
          enabled={draft.autoSummaryEnabled}
          onToggle={(value) => update('autoSummaryEnabled', value)}
          disabled={busy}
        >
          <DurationField
            id="summary-interval"
            label="Check for summaries every"
            minutes={draft.summaryIntervalMinutes}
            onChange={(value) => update('summaryIntervalMinutes', value)}
            disabled={busy || !draft.autoSummaryEnabled}
            error={errors.summaryIntervalMinutes}
          />
          <CountField
            id="summary-max-messages"
            label="Maximum new messages"
            value={draft.summaryMaxMessages}
            onChange={(value) => update('summaryMaxMessages', value)}
            max={MAX_MESSAGES_PER_RUN}
            disabled={busy || !draft.autoSummaryEnabled}
            error={errors.summaryMaxMessages}
          />
        </RuleCard>

        <RuleCard
          id="reminders"
          title="Reminders"
          help={[
            'UniFlow nudges assignees when their tasks haven’t moved.',
            `Set how often UniFlow checks for inactive tasks. The minimum is ${MIN_REMINDER_INTERVAL_MINUTES} minutes.`,
          ]}
        >
          <DurationField
            id="reminder-interval"
            label="Check for inactive tasks every"
            minutes={draft.reminderIntervalMinutes}
            onChange={(value) => update('reminderIntervalMinutes', value)}
            disabled={busy}
            error={errors.reminderIntervalMinutes}
          />
        </RuleCard>
      </SettingCard>

      <TeamSection projectId={settings.projectId} />

      {(changeCount > 0 || failure) && (
        <div className="settings-savebar" role="region" aria-label="Unsaved changes">
          <span className="settings-savebar-text">
            {failure ? (
              <span className="setting-error" role="alert">
                {failure}
              </span>
            ) : blocked ? (
              <span className="setting-error">Fix the highlighted fields to save.</span>
            ) : changeCount === 1 ? (
              '1 unsaved change'
            ) : (
              `${changeCount} unsaved changes`
            )}
          </span>
          <span className="settings-savebar-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setDraft(toDraft(settings));
                setFailure(null);
              }}
            >
              Discard
            </Button>
            <Button
              variant="primary"
              disabled={blocked || busy || changeCount === 0}
              onClick={submit}
            >
              {busy ? 'Saving…' : 'Save changes'}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
