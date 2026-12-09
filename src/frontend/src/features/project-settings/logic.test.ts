import { describe, expect, it } from 'vitest';
import type { ProjectApiKey, ProjectApiKeys } from '@/types';
import {
  API_KEY_MAX,
  API_KEY_MIN,
  MIN_AUTOMATION_INTERVAL_MINUTES,
  MIN_UNLOCKED_INTERVAL_MINUTES,
  PROJECT_API_KEY_MAX,
  addKeyBlocked,
  automationFloor,
  apiKeyNotice,
  apiKeyProblem,
  apiKeyStatus,
  keysFallbackNotice,
  normalizeApiKey,
  changedFields,
  formatDuration,
  formatQuota,
  isAddableUsername,
  looksLikeAiStudioKey,
  quotaFill,
  quotaRanOut,
  splitDuration,
  toMinutes,
  validateProjectSettings,
  type EditableProjectSettings,
} from './logic';

const draft = (overrides: Partial<EditableProjectSettings> = {}): EditableProjectSettings => ({
  name: 'UniFlow Release',
  autoExtractEnabled: false,
  // What a project that has configured nothing starts with: both automations check
  // every hour, and the cooldown sits at the shared-quota floor.
  extractIntervalMinutes: 60,
  autoSummaryEnabled: false,
  summaryIntervalMinutes: 60,
  maxMessagesPerRun: 200,
  llmCooldownMinutes: 30,
  reminderIntervalMinutes: 1440,
  ...overrides,
});

describe('duration conversion', () => {
  it('reads a whole day as one day rather than 1440 minutes', () => {
    expect(splitDuration(1440)).toEqual({ value: 1, unit: 'days' });
    expect(formatDuration(1440)).toBe('1 day');
  });

  it('keeps a value that no larger unit states exactly', () => {
    expect(splitDuration(45)).toEqual({ value: 45, unit: 'minutes' });
    expect(formatDuration(90)).toBe('90 minutes');
    expect(formatDuration(360)).toBe('6 hours');
  });

  it('round-trips through the unit the field shows', () => {
    for (const minutes of [30, 31, 60, 360, 1440, 2880]) {
      expect(toMinutes(splitDuration(minutes))).toBe(minutes);
    }
  });
});

describe('validateProjectSettings', () => {
  it('accepts the defaults', () => {
    expect(validateProjectSettings(draft())).toEqual({});
  });

  it('admits exactly 30 minutes for extraction, summaries, and reminders', () => {
    expect(validateProjectSettings(draft({ extractIntervalMinutes: 30 }))).not.toHaveProperty(
      'extractIntervalMinutes',
    );
    expect(validateProjectSettings(draft({ extractIntervalMinutes: 29 }))).toHaveProperty(
      'extractIntervalMinutes',
    );

    expect(validateProjectSettings(draft({ summaryIntervalMinutes: 30 }))).not.toHaveProperty(
      'summaryIntervalMinutes',
    );
    expect(validateProjectSettings(draft({ summaryIntervalMinutes: 29 }))).toHaveProperty(
      'summaryIntervalMinutes',
    );
    expect(validateProjectSettings(draft({ reminderIntervalMinutes: 30 }))).not.toHaveProperty(
      'reminderIntervalMinutes',
    );
    expect(validateProjectSettings(draft({ reminderIntervalMinutes: 29 }))).toHaveProperty(
      'reminderIntervalMinutes',
    );
  });

  it('accepts a shared message limit from 1 to 200', () => {
    expect(validateProjectSettings(draft({ maxMessagesPerRun: 200 }))).toEqual({});
    expect(validateProjectSettings(draft({ maxMessagesPerRun: 201 }))).toHaveProperty(
      'maxMessagesPerRun',
    );
    expect(validateProjectSettings(draft({ maxMessagesPerRun: 0 }))).toHaveProperty(
      'maxMessagesPerRun',
    );
  });

  it('accepts a shared cooldown starting at 30 minutes', () => {
    expect(validateProjectSettings(draft({ llmCooldownMinutes: 30 }))).toEqual({});
    // Under the floor the sentence also says what lifts it; see the AI limits tests.
    expect(validateProjectSettings(draft({ llmCooldownMinutes: 29 })).llmCooldownMinutes).toContain(
      'LLM cooldown must be at least 30 minutes',
    );
  });

  it('rejects a blank or overlong project name', () => {
    expect(validateProjectSettings(draft({ name: '   ' })).name).toBe('Enter a project name.');
    expect(validateProjectSettings(draft({ name: 'x'.repeat(61) })).name).toBe(
      'Use 60 characters or fewer.',
    );
    expect(validateProjectSettings(draft({ name: 'x'.repeat(60) }))).toEqual({});
  });

  it('rejects a fractional interval', () => {
    expect(validateProjectSettings(draft({ extractIntervalMinutes: 45.5 }))).toHaveProperty(
      'extractIntervalMinutes',
    );
  });

  it('states the floor in the unit the field reads in', () => {
    // With a key of its own the floor is a minute, so this is the sentence a project
    // sees when it asks for less than a minute rather than less than half an hour.
    expect(
      validateProjectSettings(draft({ extractIntervalMinutes: 0 }), { limitsUnlocked: true })
        .extractIntervalMinutes,
    ).toBe('Extraction runs must be at least 1 minute.');
  });

  it('validates a paused automation too, so re-enabling it cannot save a bad cadence', () => {
    const paused = draft({ autoSummaryEnabled: false, summaryIntervalMinutes: 5 });
    expect(validateProjectSettings(paused)).toHaveProperty('summaryIntervalMinutes');
  });
});

describe('changedFields', () => {
  it('sends nothing when nothing moved', () => {
    expect(changedFields(draft(), draft())).toEqual({});
  });

  it('sends only what moved, with the name trimmed', () => {
    const saved = draft();
    const edited = draft({ name: '  Mobile Prototype  ', extractIntervalMinutes: 120 });
    expect(changedFields(saved, edited)).toEqual({
      name: 'Mobile Prototype',
      extractIntervalMinutes: 120,
    });
  });

  it('treats a name that differs only by padding as unchanged', () => {
    expect(changedFields(draft(), draft({ name: ' UniFlow Release ' }))).toEqual({});
  });
});

describe('isAddableUsername', () => {
  it('accepts an account name and rejects noise', () => {
    expect(isAddableUsername('khang')).toBe(true);
    expect(isAddableUsername('  minh.tam-01 ')).toBe(true);
    expect(isAddableUsername('')).toBe(false);
    expect(isAddableUsername('a')).toBe(false);
    expect(isAddableUsername('two words')).toBe(false);
  });
});

const aKey = (overrides: Partial<ProjectApiKey> = {}): ProjectApiKey => ({
  id: 4,
  provider: 'gemini',
  state: 'active',
  keyHint: 'AIza…7fQ2',
  addedAt: '2026-12-09T08:12:00Z',
  quota: { limit: 4000, remaining: 1840, checkedAt: '2026-12-09T09:40:00Z' },
  ...overrides,
});

const aCollection = (keys: ProjectApiKey[]): ProjectApiKeys => ({
  projectId: 1,
  keys,
  limitsUnlocked: keys.some((key) => key.state === 'active'),
});

/** A key shaped the way Google AI Studio issues them: `AIza` and 35 more characters. */
const UNLOCKED = { limitsUnlocked: true };

describe("AI limits against the project's own quota", () => {
  it('holds a project on shared quota to the 30-minute floors', () => {
    expect(automationFloor(false)).toBe(MIN_AUTOMATION_INTERVAL_MINUTES);
    for (const field of [
      'extractIntervalMinutes',
      'summaryIntervalMinutes',
      'llmCooldownMinutes',
    ] as const) {
      expect(validateProjectSettings(draft({ [field]: 29 }))).toHaveProperty(field);
    }
  });

  it('lets a project with quota of its own go down to a minute', () => {
    expect(automationFloor(true)).toBe(MIN_UNLOCKED_INTERVAL_MINUTES);
    const tight = draft({
      extractIntervalMinutes: 5,
      summaryIntervalMinutes: 5,
      llmCooldownMinutes: 1,
    });
    expect(validateProjectSettings(tight, UNLOCKED)).toEqual({});
    // The very same draft is refused while the project runs on shared quota.
    expect(Object.keys(validateProjectSettings(tight))).toEqual(
      expect.arrayContaining(['extractIntervalMinutes', 'summaryIntervalMinutes']),
    );
  });

  it('defaults to locked, so a caller that has not read the keys cannot open the floors', () => {
    expect(validateProjectSettings(draft({ llmCooldownMinutes: 5 }))).toHaveProperty(
      'llmCooldownMinutes',
    );
  });

  it('says how to be rid of the shared-quota floor instead of only naming it', () => {
    expect(validateProjectSettings(draft({ llmCooldownMinutes: 5 })).llmCooldownMinutes).toBe(
      "LLM cooldown must be at least 30 minutes while this project runs on UniFlow's shared AI quota. Add your own AI key to go lower.",
    );
  });

  it('still refuses a value no key can buy', () => {
    expect(validateProjectSettings(draft({ llmCooldownMinutes: 0 }), UNLOCKED)).toHaveProperty(
      'llmCooldownMinutes',
    );
    expect(
      validateProjectSettings(draft({ extractIntervalMinutes: 2.5 }), UNLOCKED),
    ).toHaveProperty('extractIntervalMinutes');
  });

  it('keeps reminders at 30 minutes even with a key, because they call no model', () => {
    expect(validateProjectSettings(draft({ reminderIntervalMinutes: 5 }), UNLOCKED)).toHaveProperty(
      'reminderIntervalMinutes',
    );
    expect(
      validateProjectSettings(draft({ reminderIntervalMinutes: 30 }), UNLOCKED),
    ).not.toHaveProperty('reminderIntervalMinutes');
  });

  it('caps a run at 200 messages in both states', () => {
    for (const limits of [undefined, UNLOCKED]) {
      expect(validateProjectSettings(draft({ maxMessagesPerRun: 201 }), limits)).toHaveProperty(
        'maxMessagesPerRun',
      );
      expect(validateProjectSettings(draft({ maxMessagesPerRun: 200 }), limits)).not.toHaveProperty(
        'maxMessagesPerRun',
      );
    }
  });
});

describe('LLM cooldown against the automation it regulates', () => {
  it('refuses a cooldown longer than an automation that is on', () => {
    const errors = validateProjectSettings(
      draft({ autoExtractEnabled: true, extractIntervalMinutes: 30, llmCooldownMinutes: 45 }),
    );
    expect(errors.llmCooldownMinutes).toBe(
      'LLM cooldown cannot be longer than Task suggestions, which runs every 30 minutes.',
    );
    // The interval itself is fine; one error, one field to fix.
    expect(errors).not.toHaveProperty('extractIntervalMinutes');
  });

  it('allows a cooldown equal to the interval', () => {
    expect(
      validateProjectSettings(
        draft({ autoExtractEnabled: true, extractIntervalMinutes: 45, llmCooldownMinutes: 45 }),
      ),
    ).toEqual({});
  });

  it('ignores the interval of an automation that is off', () => {
    expect(
      validateProjectSettings(
        draft({ autoExtractEnabled: false, extractIntervalMinutes: 30, llmCooldownMinutes: 45 }),
      ),
    ).toEqual({});
  });

  it('names the tighter of the two automations, so one fix settles both', () => {
    const errors = validateProjectSettings(
      draft({
        autoExtractEnabled: true,
        extractIntervalMinutes: 120,
        autoSummaryEnabled: true,
        summaryIntervalMinutes: 60,
        llmCooldownMinutes: 180,
      }),
    );
    expect(errors.llmCooldownMinutes).toBe(
      'LLM cooldown cannot be longer than Chat summaries, which runs every 1 hour.',
    );
  });

  it('reports the floor first when the cooldown breaks both rules', () => {
    const errors = validateProjectSettings(
      draft({ autoSummaryEnabled: true, summaryIntervalMinutes: 60, llmCooldownMinutes: 5 }),
    );
    expect(errors.llmCooldownMinutes).toContain('Add your own AI key');
  });
});

describe('quotaRanOut', () => {
  const snapshot = (limitsUnlocked: boolean, keyIds = [4, 5]) => ({ limitsUnlocked, keyIds });

  it('is the moment the last key with quota runs dry', () => {
    expect(quotaRanOut(snapshot(true), snapshot(false))).toBe(true);
    // Order of the ids is not part of the comparison.
    expect(quotaRanOut(snapshot(true, [5, 4]), snapshot(false, [4, 5]))).toBe(true);
  });

  it('says nothing without a previous reading of the same project', () => {
    expect(quotaRanOut(null, snapshot(false))).toBe(false);
  });

  it('says nothing when the limits were already locked', () => {
    expect(quotaRanOut(snapshot(false), snapshot(false))).toBe(false);
  });

  it('says nothing when the key list changed, because that was someone editing', () => {
    // The manager removed the key that had the quota: a deliberate act, not news.
    expect(quotaRanOut(snapshot(true, [4, 5]), snapshot(false, [5]))).toBe(false);
    expect(quotaRanOut(snapshot(true, [4, 5]), snapshot(false, [4, 5, 6]))).toBe(false);
  });

  it('says nothing about a project that holds no keys at all', () => {
    expect(quotaRanOut(snapshot(true, []), snapshot(false, []))).toBe(false);
  });

  it('says nothing once quota is back', () => {
    expect(quotaRanOut(snapshot(false), snapshot(true))).toBe(false);
  });
});

const studioKey = (tail = 'ZzZz') => `AIza${'Q'.repeat(35 - tail.length)}${tail}`;
/** The newer auth key: the `AQ.` prefix, a dot, and no fixed width. */
const authKey = (tail = 'ZzZz') => `AQ.Ab8RN6${'Q'.repeat(50)}${tail}`;

describe('normalizeApiKey', () => {
  it('takes the key out of a copied env line', () => {
    expect(normalizeApiKey(`GEMINI_API_KEY=${studioKey()}`)).toBe(studioKey());
    expect(normalizeApiKey(`  GEMINI_API_KEY = "${studioKey()}"  `)).toBe(studioKey());
    expect(normalizeApiKey(`'${studioKey()}'`)).toBe(studioKey());
  });

  it('leaves a bare key alone', () => {
    expect(normalizeApiKey(`  ${studioKey()}  `)).toBe(studioKey());
  });

  it('does not strip a quote that opens without closing', () => {
    expect(normalizeApiKey(`"${studioKey()}`)).toBe(`"${studioKey()}`);
  });
});

describe('apiKeyProblem', () => {
  it('accepts a classic AIza key, however it was pasted', () => {
    expect(apiKeyProblem(studioKey())).toBeNull();
    expect(apiKeyProblem(`  ${studioKey()}  `)).toBeNull();
    expect(apiKeyProblem(`GEMINI_API_KEY="${studioKey()}"`)).toBeNull();
  });

  it('accepts the newer AQ. auth key Google AI Studio now issues', () => {
    // The old rule was `^AIza[A-Za-z0-9_-]{35}$`, which refused these outright: both
    // the prefix and the dot failed it, so a key the person had just copied from
    // Google was rejected before the request left the browser.
    expect(apiKeyProblem(authKey())).toBeNull();
  });

  it('does not judge a key by its shape, which the provider may change', () => {
    // Letters, digits, dot, hyphen, underscore, at any length a column can hold.
    expect(apiKeyProblem('_-09azAZ._-09azAZ._-09azAZ')).toBeNull();
    expect(apiKeyProblem(`sk-proj-${'0'.repeat(40)}`)).toBeNull();
  });

  it('asks for a key when the field is empty', () => {
    expect(apiKeyProblem('   ')).toBe('Paste the key from Google AI Studio.');
  });

  it('rejects a key too short to be whole', () => {
    expect(apiKeyProblem('AIzaQQQ')).toBe(
      'That is only 7 characters, so part of the key is missing. Copy the whole key.',
    );
    expect(apiKeyProblem('A'.repeat(API_KEY_MIN))).toBeNull();
  });

  it('rejects characters no key carries', () => {
    expect(apiKeyProblem(`AIza${'Q'.repeat(34)}!`)).toBe(
      'A key uses only letters, digits, dots, hyphens and underscores.',
    );
  });

  it('rejects a key broken across lines, which is the usual paste mistake', () => {
    expect(apiKeyProblem('AIzaSyB0\nExampleExampleExample')).toBe(
      'A key has no spaces. Paste it again without line breaks.',
    );
  });

  it('rejects a key wider than the column that stores it', () => {
    expect(apiKeyProblem(`AIza${'Q'.repeat(API_KEY_MAX)}`)).toBe(
      `A key is ${API_KEY_MAX} characters or fewer.`,
    );
  });
});

describe('looksLikeAiStudioKey', () => {
  it('knows both shapes Google issues', () => {
    expect(looksLikeAiStudioKey(studioKey())).toBe(true);
    expect(looksLikeAiStudioKey(authKey())).toBe(true);
    expect(looksLikeAiStudioKey(`GEMINI_API_KEY="${authKey()}"`)).toBe(true);
  });

  it('does not recognise an AIza key of the wrong width', () => {
    expect(looksLikeAiStudioKey(`${studioKey()}X`)).toBe(false);
  });

  it('does not recognise a key from another provider', () => {
    expect(looksLikeAiStudioKey(`sk-proj-${'0'.repeat(40)}`)).toBe(false);
  });
});

describe('apiKeyNotice', () => {
  it('says nothing about a key Google is known to issue', () => {
    expect(apiKeyNotice(studioKey())).toBeNull();
    expect(apiKeyNotice(authKey())).toBeNull();
  });

  it('says nothing when the key cannot be sent at all, because that is the error', () => {
    expect(apiKeyNotice('   ')).toBeNull();
    expect(apiKeyNotice('AIzaQQQ')).toBeNull();
  });

  it('notes an unfamiliar key without refusing it', () => {
    const notice = apiKeyNotice(`sk-proj-${'0'.repeat(40)}`);
    expect(notice).toContain('does not look like');
    expect(notice).toContain('AQ.');
  });
});

describe('quotaFill', () => {
  it('reads the share of the allowance still left', () => {
    expect(quotaFill({ limit: 4000, remaining: 1000, checkedAt: '' })).toBe(0.25);
  });

  it('reads empty when there is no quota to show', () => {
    expect(quotaFill(null)).toBe(0);
    expect(quotaFill({ limit: 0, remaining: 10, checkedAt: '' })).toBe(0);
  });

  it('stays within the bar when the provider reports more left than the limit', () => {
    expect(quotaFill({ limit: 100, remaining: 400, checkedAt: '' })).toBe(1);
    expect(quotaFill({ limit: 100, remaining: -5, checkedAt: '' })).toBe(0);
  });
});

describe('formatQuota', () => {
  it('names both numbers with thousands separators', () => {
    expect(formatQuota({ limit: 4000, remaining: 1840, checkedAt: '' })).toBe(
      '1,840 of 4,000 requests left',
    );
  });

  it('says plainly when nothing is left', () => {
    expect(formatQuota({ limit: 4000, remaining: 0, checkedAt: '' })).toBe(
      'No requests left of 4,000',
    );
  });

  it('shows no sentence when the provider reports no quota', () => {
    expect(formatQuota(null)).toBeNull();
  });
});

describe('apiKeyStatus', () => {
  it('gives each key state its own tone', () => {
    expect(apiKeyStatus(aKey()).tone).toBe('good');
    expect(apiKeyStatus(aKey({ state: 'exhausted' })).tone).toBe('warn');
    expect(apiKeyStatus(aKey({ state: 'invalid' })).tone).toBe('bad');
  });
});

describe('keysFallbackNotice', () => {
  it('stays quiet while a key still has quota, and with no keys at all', () => {
    expect(keysFallbackNotice(aCollection([aKey()]))).toBeNull();
    expect(keysFallbackNotice(aCollection([]))).toBeNull();
  });

  it('names the defaults the limits fell back to once every key is spent', () => {
    const notice = keysFallbackNotice(
      aCollection([aKey({ state: 'exhausted' }), aKey({ id: 5, state: 'invalid' })]),
    );
    expect(notice).toContain('30 minutes');
    expect(notice).toContain('200 messages');
  });
});

describe('addKeyBlocked', () => {
  it('allows another key up to the rotation the backend already runs', () => {
    const keys = Array.from({ length: PROJECT_API_KEY_MAX - 1 }, (_, index) =>
      aKey({ id: index + 1 }),
    );
    expect(addKeyBlocked(aCollection(keys))).toBeNull();
  });

  it('stops at the rotation width and says how to make room', () => {
    const keys = Array.from({ length: PROJECT_API_KEY_MAX }, (_, index) => aKey({ id: index + 1 }));
    expect(addKeyBlocked(aCollection(keys))).toBe(
      `A project uses at most ${PROJECT_API_KEY_MAX} keys. Remove one to add another.`,
    );
  });
});
