// Pure rules behind the project settings screen: the bounds from
// prepared_docs/api-contract/project-settings-api-contract.md, the duration control's
// minute/unit conversion, and the sentences each automation card uses to describe itself.
import type { ProjectSettingsDraft } from '@/types';

export const PROJECT_NAME_MAX = 60;

/** Task suggestions and chat summaries share the same minimum interval. */
export const MIN_AUTOMATION_INTERVAL_MINUTES = 30;
export const MIN_LLM_COOLDOWN_MINUTES = 30;
export const MIN_REMINDER_INTERVAL_MINUTES = 30;

export const MAX_MESSAGES_PER_LLM_RUN = 200;
/** One day, the cadence a project starts reminders on. */
export const DEFAULT_REMINDER_INTERVAL_MINUTES = 1440;
/** Largest value SQL Server stores in an `int` column. */
export const MAX_INTERVAL_MINUTES = 2_147_483_647;

export type DurationUnit = 'minutes' | 'hours' | 'days';

const MINUTES_PER: Record<DurationUnit, number> = { minutes: 1, hours: 60, days: 1440 };

export interface Duration {
  value: number;
  unit: DurationUnit;
}

/** Minutes for a value the person typed against a unit. */
export function toMinutes({ value, unit }: Duration): number {
  return value * MINUTES_PER[unit];
}

/**
 * The largest unit that states these minutes without a remainder, so 1440 reads as
 * "1 day" and 45 stays "45 minutes".
 */
export function splitDuration(minutes: number): Duration {
  if (!Number.isFinite(minutes)) return { value: 0, unit: 'minutes' };
  if (minutes > 0 && minutes % 1440 === 0) return { value: minutes / 1440, unit: 'days' };
  if (minutes > 0 && minutes % 60 === 0) return { value: minutes / 60, unit: 'hours' };
  return { value: minutes, unit: 'minutes' };
}

/** "45 minutes", "6 hours", "1 day" — the phrase the automation sentences read with. */
export function formatDuration(minutes: number): string {
  const { value, unit } = splitDuration(minutes);
  const noun = value === 1 ? unit.slice(0, -1) : unit;
  return `${value} ${noun}`;
}

function intervalProblem(minutes: number, floor: number, noun: string): string | null {
  if (!Number.isInteger(minutes) || minutes < floor) {
    return `${noun} must be at least ${formatDuration(floor)}.`;
  }
  if (minutes > MAX_INTERVAL_MINUTES) return `${noun} is too large to store.`;
  return null;
}

export type EditableProjectSettings = ProjectSettingsDraft;
type ProjectSettingsField = keyof EditableProjectSettings;
export type ProjectSettingsErrors = Partial<Record<ProjectSettingsField, string>>;

/** Every broken rule in the draft, keyed by field. An empty object means it can be saved. */
export function validateProjectSettings(draft: EditableProjectSettings): ProjectSettingsErrors {
  const errors: ProjectSettingsErrors = {};

  const name = draft.name.trim();
  if (!name) errors.name = 'Enter a project name.';
  else if (name.length > PROJECT_NAME_MAX) {
    errors.name = `Use ${PROJECT_NAME_MAX} characters or fewer.`;
  }

  const extract = intervalProblem(
    draft.extractIntervalMinutes,
    MIN_AUTOMATION_INTERVAL_MINUTES,
    'Extraction runs',
  );
  if (extract) errors.extractIntervalMinutes = extract;

  const summary = intervalProblem(
    draft.summaryIntervalMinutes,
    MIN_AUTOMATION_INTERVAL_MINUTES,
    'Summaries',
  );
  if (summary) errors.summaryIntervalMinutes = summary;

  const reminder = intervalProblem(
    draft.reminderIntervalMinutes,
    MIN_REMINDER_INTERVAL_MINUTES,
    'Reminders',
  );
  if (reminder) errors.reminderIntervalMinutes = reminder;

  const cooldown = intervalProblem(
    draft.llmCooldownMinutes,
    MIN_LLM_COOLDOWN_MINUTES,
    'LLM cooldown',
  );
  if (cooldown) errors.llmCooldownMinutes = cooldown;

  if (!Number.isInteger(draft.maxMessagesPerRun) || draft.maxMessagesPerRun < 1) {
    errors.maxMessagesPerRun = 'Enter at least 1 message.';
  } else if (draft.maxMessagesPerRun > MAX_MESSAGES_PER_LLM_RUN) {
    errors.maxMessagesPerRun = `Enter ${MAX_MESSAGES_PER_LLM_RUN} messages or fewer.`;
  }

  return errors;
}

/** Only the fields that changed, so a save sends a minimal PATCH. */
export function changedFields(
  saved: EditableProjectSettings,
  draft: EditableProjectSettings,
): Partial<EditableProjectSettings> {
  const patch: Partial<EditableProjectSettings> = {};
  for (const key of Object.keys(draft) as ProjectSettingsField[]) {
    const next = key === 'name' ? draft.name.trim() : draft[key];
    if (next !== saved[key]) Object.assign(patch, { [key]: next });
  }
  return patch;
}

/**
 * Whether the username typed into the team card is worth sending.
 * Accounts are named with word characters, dots and dashes.
 */
export function isAddableUsername(value: string): boolean {
  return /^[\w.-]{2,40}$/.test(value.trim());
}
