// Pure rules behind the project settings screen: the bounds from
// prepared_docs/api-contract/project-settings-api-contract.md, the duration control's
// minute/unit conversion, and the sentences each automation card uses to describe itself.
import type {
  ProjectApiKey,
  ProjectApiKeyQuota,
  ProjectApiKeys,
  ProjectSettingsDraft,
} from '@/types';

export const PROJECT_NAME_MAX = 60;

/** Task suggestions and chat summaries share the same minimum interval. */
export const MIN_AUTOMATION_INTERVAL_MINUTES = 30;
export const MIN_LLM_COOLDOWN_MINUTES = 30;
export const MIN_REMINDER_INTERVAL_MINUTES = 30;

/**
 * The floor once the project pays for its own AI: a minute, the smallest interval that
 * still means something. The 30-minute floors above exist to protect UniFlow's shared
 * quota, so a project running on a key of its own is not held to them.
 *
 * Reminders keep their 30-minute floor in both states: they nudge people and call no
 * model, so no key buys the right to nag every minute.
 */
export const MIN_UNLOCKED_INTERVAL_MINUTES = 1;

/**
 * Where an AI limit lands when the project loses the quota that bought it: one hour.
 * Applied to any of the three AI limits the project may no longer hold, and stated in
 * the dialog the manager sees, so the number they read is the number that was written.
 * Kept in step with the contract, not with this file alone.
 */
export const AI_LIMIT_RESET_MINUTES = 60;

/** The floor the three AI intervals answer to, given whether a key has quota left. */
export function automationFloor(limitsUnlocked: boolean): number {
  return limitsUnlocked ? MIN_UNLOCKED_INTERVAL_MINUTES : MIN_AUTOMATION_INTERVAL_MINUTES;
}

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

/**
 * The same rule for one of the three AI intervals. When the floor is the shared-quota
 * one, the sentence says how to be rid of it — the limit is UniFlow's, not the number's,
 * and someone typing 5 minutes deserves to learn that a key of their own buys it.
 */
function aiIntervalProblem(minutes: number, limitsUnlocked: boolean, noun: string): string | null {
  const floor = automationFloor(limitsUnlocked);
  const problem = intervalProblem(minutes, floor, noun);
  if (!problem || limitsUnlocked || !Number.isInteger(minutes) || minutes < 1) return problem;
  return `${noun} must be at least ${formatDuration(
    MIN_AUTOMATION_INTERVAL_MINUTES,
  )} while this project runs on UniFlow's shared AI quota. Add your own AI key to go lower.`;
}

export type EditableProjectSettings = ProjectSettingsDraft;
type ProjectSettingsField = keyof EditableProjectSettings;
export type ProjectSettingsErrors = Partial<Record<ProjectSettingsField, string>>;

export interface ProjectSettingsLimits {
  /**
   * Whether the project may currently set its AI intervals below the shared-quota
   * floors — true while one of its own keys still has quota. Read it from the keys
   * collection (`ProjectApiKeys.limitsUnlocked`), never derive it here.
   */
  limitsUnlocked: boolean;
}

/**
 * Locked unless told otherwise. A caller that has not yet read the project's keys must
 * not get the loose floors by accident: too strict for a moment is a fixable
 * annoyance, while too loose writes a value the server will refuse or the database
 * will clamp.
 */
const LOCKED: ProjectSettingsLimits = { limitsUnlocked: false };

/**
 * `cooldown ≤ interval` for one automation, checked only while that automation is on.
 * A cooldown longer than the interval would silently swallow runs: the schedule would
 * come due and the cooldown would refuse it. Off automations are left alone — their
 * interval is stored but idle, and nothing is swallowed.
 */
function cooldownCeiling(draft: EditableProjectSettings): { minutes: number; card: string } | null {
  const active: { minutes: number; card: string }[] = [];
  if (draft.autoExtractEnabled && Number.isInteger(draft.extractIntervalMinutes)) {
    active.push({ minutes: draft.extractIntervalMinutes, card: 'Task suggestions' });
  }
  if (draft.autoSummaryEnabled && Number.isInteger(draft.summaryIntervalMinutes)) {
    active.push({ minutes: draft.summaryIntervalMinutes, card: 'Chat summaries' });
  }
  // The tighter of the two is the one to name: fixing it fixes both.
  return active.sort((a, b) => a.minutes - b.minutes)[0] ?? null;
}

/** Every broken rule in the draft, keyed by field. An empty object means it can be saved. */
export function validateProjectSettings(
  draft: EditableProjectSettings,
  limits: ProjectSettingsLimits = LOCKED,
): ProjectSettingsErrors {
  const errors: ProjectSettingsErrors = {};
  const { limitsUnlocked } = limits;

  const name = draft.name.trim();
  if (!name) errors.name = 'Enter a project name.';
  else if (name.length > PROJECT_NAME_MAX) {
    errors.name = `Use ${PROJECT_NAME_MAX} characters or fewer.`;
  }

  const extract = aiIntervalProblem(
    draft.extractIntervalMinutes,
    limitsUnlocked,
    'Extraction runs',
  );
  if (extract) errors.extractIntervalMinutes = extract;

  const summary = aiIntervalProblem(draft.summaryIntervalMinutes, limitsUnlocked, 'Summaries');
  if (summary) errors.summaryIntervalMinutes = summary;

  // Reminders send no AI request, so their floor does not move with the project's quota.
  const reminder = intervalProblem(
    draft.reminderIntervalMinutes,
    MIN_REMINDER_INTERVAL_MINUTES,
    'Reminders',
  );
  if (reminder) errors.reminderIntervalMinutes = reminder;

  const cooldown = aiIntervalProblem(draft.llmCooldownMinutes, limitsUnlocked, 'LLM cooldown');
  if (cooldown) errors.llmCooldownMinutes = cooldown;
  else {
    const ceiling = cooldownCeiling(draft);
    if (ceiling && draft.llmCooldownMinutes > ceiling.minutes) {
      // One error, one place to fix it: the two interval fields stay unmarked.
      errors.llmCooldownMinutes = `LLM cooldown cannot be longer than ${
        ceiling.card
      }, which runs every ${formatDuration(ceiling.minutes)}.`;
    }
  }

  if (!Number.isInteger(draft.maxMessagesPerRun) || draft.maxMessagesPerRun < 1) {
    errors.maxMessagesPerRun = 'Enter at least 1 message.';
  } else if (draft.maxMessagesPerRun > MAX_MESSAGES_PER_LLM_RUN) {
    // Capped in both states: a key of your own buys a faster schedule, not a bigger run.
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

/** The width of `Project_Api_Key.api_key`, so the field stops where the column does. */
export const API_KEY_MAX = 500;

/** The rotation width the backend already runs for `GEMINI_API_KEY_1…_10`. */
export const PROJECT_API_KEY_MAX = 10;

/**
 * What a provider key may be made of. Google's keys are URL-safe base64 with dots, and
 * the client has no business being stricter than that: the only authority on whether a
 * key is a real Google AI Studio key is Google, which the browser cannot ask (CORS, and
 * a browser-side probe would leak the key into page context). So the rules here only
 * catch what is unsendable — an empty field, a paste broken across lines, something far
 * too short to be a key — and the server's probe decides the rest.
 */
const API_KEY_BODY = /^[A-Za-z0-9._-]+$/;

/** Shorter than this is a truncated paste, not a key. The shortest Google key is 39. */
export const API_KEY_MIN = 20;

/**
 * The prefixes Google AI Studio has issued keys under: the classic `AIza` key, 39
 * characters in all, and the newer `AQ.` auth key, which is longer and has no fixed
 * width. Used for a **hint only**. An earlier version of this card required
 * `^AIza[A-Za-z0-9_-]{35}$` and so refused every `AQ.` key — a valid key the person
 * had just copied from Google. Never block on a provider's key format again: it is
 * the provider's to change, and it changed.
 */
export const AI_STUDIO_KEY_PREFIXES = ['AIza', 'AQ.'] as const;

/** Whether this is one of the shapes Google is known to issue. */
export function looksLikeAiStudioKey(value: string): boolean {
  const key = normalizeApiKey(value);
  if (key.startsWith('AIza')) return key.length === 39;
  return key.startsWith('AQ.') && key.length > API_KEY_MIN;
}

/**
 * The key inside what was pasted. Keys get copied with surrounding whitespace, wrapping
 * quotes, or the `GEMINI_API_KEY=` of the .env line they sat on; all three are
 * unambiguous, so they are stripped rather than complained about.
 */
export function normalizeApiKey(value: string): string {
  let key = value.trim();
  key = key.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, '');
  const quoted = /^(['"`])(.*)\1$/.exec(key);
  if (quoted) key = quoted[2].trim();
  return key;
}

/**
 * Why this pasted key cannot be sent at all, or null when it can. Whether the key
 * *works* is not decided here — `POST /api/ai-keys/validate` asks Google that.
 */
export function apiKeyProblem(value: string): string | null {
  const key = normalizeApiKey(value);
  if (!key) return 'Paste the key from Google AI Studio.';
  if (/\s/.test(key)) return 'A key has no spaces. Paste it again without line breaks.';
  if (key.length > API_KEY_MAX) return `A key is ${API_KEY_MAX} characters or fewer.`;
  if (key.length < API_KEY_MIN) {
    return `That is only ${key.length} characters, so part of the key is missing. Copy the whole key.`;
  }
  if (!API_KEY_BODY.test(key)) {
    return 'A key uses only letters, digits, dots, hyphens and underscores.';
  }
  return null;
}

/**
 * A remark to show beside a sendable key that matches neither shape Google issues —
 * a warning, not a refusal, because Google may issue a shape this client has never
 * heard of. Null when there is nothing to say.
 */
export function apiKeyNotice(value: string): string | null {
  if (apiKeyProblem(value) || looksLikeAiStudioKey(value)) return null;
  return 'This does not look like a Google AI Studio key (those start with AIza or AQ.). UniFlow will check it with Google when you add it.';
}

/** How full one key's quota bar reads, 0 through 1. Unknown quota reads empty. */
export function quotaFill(quota: ProjectApiKeyQuota | null): number {
  if (!quota || !Number.isFinite(quota.limit) || quota.limit <= 0) return 0;
  const remaining = Number.isFinite(quota.remaining) ? quota.remaining : 0;
  return Math.min(1, Math.max(0, remaining / quota.limit));
}

/** "1,840 of 4,000 requests left" — the figure beside one key's quota bar. */
export function formatQuota(quota: ProjectApiKeyQuota | null): string | null {
  if (!quota || !Number.isFinite(quota.limit) || quota.limit <= 0) return null;
  const remaining = Math.max(0, Number.isFinite(quota.remaining) ? quota.remaining : 0);
  const count = (value: number) => value.toLocaleString('en-US');
  if (remaining === 0) return `No requests left of ${count(quota.limit)}`;
  return `${count(remaining)} of ${count(quota.limit)} requests left`;
}

export interface ApiKeyStatus {
  /** Drives one key row's single status colour. */
  tone: 'good' | 'warn' | 'bad';
  headline: string;
}

/** What one stored key's row says about itself. */
export function apiKeyStatus(key: ProjectApiKey): ApiKeyStatus {
  switch (key.state) {
    case 'active':
      return { tone: 'good', headline: 'In use' };
    case 'exhausted':
      return { tone: 'warn', headline: 'Out of quota' };
    default:
      return { tone: 'bad', headline: 'Rejected' };
  }
}

/**
 * The one line under the list, and only when something changed that the rows cannot
 * show on their own: every key is spent, so the project's AI limits were reset. Null
 * the rest of the time — what the keys do is in the card's help, not in the body.
 */
export function keysFallbackNotice(collection: ProjectApiKeys): string | null {
  if (!collection.keys.length || collection.limitsUnlocked) return null;
  return `No key has quota left, so any AI limit set under ${formatDuration(
    MIN_AUTOMATION_INTERVAL_MINUTES,
  )} went back to ${formatDuration(
    AI_LIMIT_RESET_MINUTES,
  )}, and a run is capped at ${MAX_MESSAGES_PER_LLM_RUN} messages again. UniFlow runs this project on its shared quota until quota returns.`;
}

/** One reading of a project's keys, as the quota watch compares them. */
export interface KeysSnapshot {
  limitsUnlocked: boolean;
  /** `Project_Api_Key.id` of every key the project held, in any order. */
  keyIds: number[];
}

/**
 * Whether this reading is the moment the project's own quota ran out — the one event
 * the manager has to be told about, because the server resets the project's AI limits
 * with it.
 *
 * Deliberately narrow. It is **not** news when:
 * - there is nothing to compare against yet (first reading, or the manager just
 *   switched project): the limits may have been locked all along;
 * - the limits were already locked;
 * - the key list changed, which means a key was added or removed — a removal has its
 *   own consequence that the keys card already states, and is not a surprise;
 * - the project holds no keys at all, which is simply a project on shared quota.
 */
export function quotaRanOut(previous: KeysSnapshot | null, current: KeysSnapshot): boolean {
  if (!previous || current.limitsUnlocked || !previous.limitsUnlocked) return false;
  if (!current.keyIds.length) return false;
  const same = (ids: number[]) => [...ids].sort((a, b) => a - b).join(',');
  return same(previous.keyIds) === same(current.keyIds);
}

/** Why no further key can be added, or null when one can. */
export function addKeyBlocked(collection: ProjectApiKeys): string | null {
  if (collection.keys.length >= PROJECT_API_KEY_MAX) {
    return `A project uses at most ${PROJECT_API_KEY_MAX} keys. Remove one to add another.`;
  }
  return null;
}
