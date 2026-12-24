import { useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Button, LoadingState } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { settingsError } from '@/services/api/projectSettings';
import type { Project, ProjectSettings } from '@/types';
import { ApiKeySection } from './ApiKeySection';
import { DeleteProjectSection } from './DeleteProjectSection';
import { CountField, DurationField, SettingsField } from './DurationField';
import { RuleCard } from './RuleCard';
import { SettingCard } from './SettingCard';
import { TeamSection } from './TeamSection';
import {
  MAX_MESSAGES_PER_LLM_RUN,
  MIN_AUTOMATION_INTERVAL_MINUTES,
  MIN_REMINDER_INTERVAL_MINUTES,
  PROJECT_NAME_MAX,
  automationFloor,
  changedFields,
  formatDuration,
  validateProjectSettings,
  type EditableProjectSettings,
} from './logic';
import {
  useProjectApiKeys,
  useProjectSettings,
  useSaveProjectSettings,
} from './useProjectSettings';

const toDraft = (settings: ProjectSettings): EditableProjectSettings => ({
  name: settings.name,
  autoExtractEnabled: settings.autoExtractEnabled,
  extractIntervalMinutes: settings.extractIntervalMinutes,
  autoSummaryEnabled: settings.autoSummaryEnabled,
  summaryIntervalMinutes: settings.summaryIntervalMinutes,
  maxMessagesPerRun: settings.maxMessagesPerRun,
  llmCooldownMinutes: settings.llmCooldownMinutes,
  reminderIntervalMinutes: settings.reminderIntervalMinutes,
});

/** Everything a manager can change about one project, in one column. */
export function ProjectSettingsScreen({
  userId,
  projectId,
  previewProject,
}: {
  userId: number;
  projectId: number;
  previewProject?: Project;
}) {
  const { data, isPending, isError, error, refetch, isFetching } = useProjectSettings(
    userId,
    projectId,
    previewProject,
  );

  if (isPending) {
    return (
      <LoadingState
        size="lg"
        title="Loading project settings…"
        description="Fetching project configuration, AI limits, and members."
      />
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
      <SettingsForm
        userId={userId}
        key={projectId}
        settings={data}
        preview={Boolean(previewProject)}
      />
    </Tooltip.Provider>
  );
}

function SettingsForm({
  userId,
  settings,
  preview,
}: {
  userId: number;
  settings: ProjectSettings;
  preview: boolean;
}) {
  const save = useSaveProjectSettings(userId, settings.projectId);
  const showToast = useToast();
  // The project's own AI keys decide how low these limits may go. While that answer is
  // still loading, or could not be read, the limits stay locked: too strict for a
  // moment is fixable, too loose writes a value the server refuses.
  const keys = useProjectApiKeys(userId, settings.projectId);
  const limitsUnlocked = Boolean(keys.data?.limitsUnlocked);
  const floor = automationFloor(limitsUnlocked);
  const [draft, setDraft] = useState<EditableProjectSettings>(() => toDraft(settings));
  const [failure, setFailure] = useState<string | null>(null);
  const [previousSettings, setPreviousSettings] = useState(settings);

  const saved = toDraft(settings);
  if (previousSettings !== settings) {
    // A reset can arrive while the form is open. Keep the manager's pending edits.
    setPreviousSettings(settings);
    setDraft({ ...saved, ...changedFields(toDraft(previousSettings), draft) });
  }

  const errors = validateProjectSettings(draft, { limitsUnlocked });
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
        title="General settings"
        help={[
          `The project name appears in the project switcher. Use 1–${PROJECT_NAME_MAX} characters.`,
        ]}
      >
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
      </SettingCard>

      <SettingCard
        title="AI usage limits"
        help={[
          'Both AI limits apply to task suggestions and chat summaries.',
          `LLM cooldown is the minimum time between AI requests. Enter at least ${formatDuration(floor)}.`,
          'LLM cooldown cannot be longer than the interval of an automation that is on, or the cooldown would swallow its runs.',
          `Maximum messages per run caps how many messages AI processes in one run. Enter 1–${MAX_MESSAGES_PER_LLM_RUN}.`,
          limitsUnlocked
            ? `This project runs on its own AI key, so the intervals here and below can go as low as ${formatDuration(
              floor,
            )}. The ${MAX_MESSAGES_PER_LLM_RUN}-message cap stays either way.`
            : `On UniFlow's shared AI quota the minimum is ${formatDuration(
              MIN_AUTOMATION_INTERVAL_MINUTES,
            )}. Add your own AI key below to go lower.`,
        ]}
      >
        <div className="settings-fields">
          <DurationField
            id="llm-cooldown"
            label="LLM cooldown"
            minutes={draft.llmCooldownMinutes}
            onChange={(value) => update('llmCooldownMinutes', value)}
            disabled={busy}
            error={errors.llmCooldownMinutes}
          />
          <CountField
            id="max-messages-per-run"
            label="Maximum messages per run"
            value={draft.maxMessagesPerRun}
            onChange={(value) => update('maxMessagesPerRun', value)}
            max={MAX_MESSAGES_PER_LLM_RUN}
            disabled={busy}
            error={errors.maxMessagesPerRun}
          />
        </div>
      </SettingCard>

      <ApiKeySection projectId={settings.projectId} />

      <SettingCard
        title="Automation"
        help={[
          'Set how UniFlow suggests tasks, summarizes chats, and sends reminders.',
          'Select Save changes to apply your settings.',
        ]}
      >
        {settings.platform === 'Telegram' && (
          <div className="settings-platform-notice" role="note">
            <div className="settings-platform-notice-head">
              <span className="settings-platform-badge">Telegram Setup</span>
              <strong>Topic permissions required</strong>
            </div>
            <ol className="settings-platform-steps">
              <li>
                Promote the bot to <strong>Admin</strong> with <code>Manage topics</code> enabled (
                <kbd>Group Settings</kbd> → <kbd>Administrators</kbd> → <kbd>Add Admin</kbd>).
              </li>
              <li>
                Turn on <code>Topics</code> for the group (<kbd>Group Settings</kbd> →{' '}
                <kbd>Edit</kbd> → <kbd>Topics</kbd>) and save.
              </li>
            </ol>
          </div>
        )}
        <RuleCard
          id="auto-extract"
          title="Task suggestions"
          help={[
            'When on, UniFlow scans new messages from the connected chat and suggests tasks for review.',
            `Set how often UniFlow checks for messages. The minimum is ${formatDuration(floor)}.`,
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
            `Set the check interval to at least ${formatDuration(floor)}.`,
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
        </RuleCard>

        <RuleCard
          id="reminders"
          title="Reminders"
          help={[
            'UniFlow nudges assignees when their tasks haven’t moved.',
            `Set how often UniFlow checks for inactive tasks. The minimum is ${formatDuration(
              MIN_REMINDER_INTERVAL_MINUTES,
            )}, with or without an AI key of your own: a reminder sends no AI request.`,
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

      <TeamSection userId={userId} projectId={settings.projectId} platform={settings.platform} />

      <DeleteProjectSection settings={settings} preview={preview} />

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
