import { describe, expect, it } from 'vitest';
import {
  changedFields,
  formatDuration,
  isAddableUsername,
  splitDuration,
  toMinutes,
  validateProjectSettings,
  type EditableProjectSettings,
} from './logic';

const draft = (overrides: Partial<EditableProjectSettings> = {}): EditableProjectSettings => ({
  name: 'UniFlow Release',
  autoExtractEnabled: false,
  extractIntervalMinutes: 30,
  autoSummaryEnabled: false,
  summaryIntervalMinutes: 60,
  maxMessagesPerRun: 200,
  llmCooldownMinutes: 45,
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
    expect(validateProjectSettings(draft({ llmCooldownMinutes: 29 })).llmCooldownMinutes).toBe(
      'LLM cooldown must be at least 30 minutes.',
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
    expect(
      validateProjectSettings(draft({ extractIntervalMinutes: 1 })).extractIntervalMinutes,
    ).toBe('Extraction runs must be at least 30 minutes.');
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
