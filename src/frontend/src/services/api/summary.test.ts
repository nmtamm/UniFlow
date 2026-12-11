import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getProjectSummary,
  getSummarySettings,
  summarizeProject,
  summaryApiEnabled,
  summaryFailure,
  updateSummarySettings,
} from './summary';
import type { SummaryResponse } from './dto/summary.dto';

const RESPONSE: SummaryResponse = {
  project_id: 1,
  summary: '## Overview\nSprint scope agreed.',
  is_new: true,
  latest_summarization_time: '2026-11-13T12:30:00Z',
  new_messages_count: 14,
  model: 'configured-model-name',
  tokens_used: 1240,
  reason: 'generated',
};

/** Builds the axios error shape the client reads, including response headers. */
function httpError(status: number, data?: unknown, headers: Record<string, string> = {}) {
  const error = new AxiosError('Request failed');
  error.response = {
    status,
    statusText: '',
    data,
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
  } as never;
  return error;
}

afterEach(() => vi.restoreAllMocks());

/** These cases exercise the HTTP client, so they need the real API switched on. */
function useRealApi() {
  beforeEach(() => vi.stubEnv('VITE_SUMMARY_API', 'true'));
}

describe('summaryApiEnabled', () => {
  it('is off unless the flag is exactly "true"', () => {
    vi.stubEnv('VITE_SUMMARY_API', 'false');
    expect(summaryApiEnabled()).toBe(false);
    vi.stubEnv('VITE_SUMMARY_API', 'true');
    expect(summaryApiEnabled()).toBe(true);
  });
});

describe('getProjectSummary', () => {
  useRealApi();

  it('reads the stored summary and maps it to the domain shape', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: RESPONSE });

    const summary = await getProjectSummary(1);

    expect(get).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/projects\/1\/summary$/),
      expect.anything(),
    );
    expect(summary).toEqual({
      projectId: 1,
      markdown: '## Overview\nSprint scope agreed.',
      isNew: true,
      latestSummarizationTime: '2026-11-13T12:30:00Z',
      newMessagesCount: 14,
      model: 'configured-model-name',
      tokensUsed: 1240,
      reason: 'generated',
    });
  });

  it('maps the pre-first-summary nulls without inventing values', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: {
        ...RESPONSE,
        summary: null,
        latest_summarization_time: null,
        model: null,
        tokens_used: 0,
        is_new: false,
        new_messages_count: 0,
        reason: 'cached',
      },
    });

    const summary = await getProjectSummary(1);

    expect(summary.markdown).toBeNull();
    expect(summary.latestSummarizationTime).toBeNull();
    expect(summary.model).toBeNull();
    expect(summary.tokensUsed).toBe(0);
    expect(summary.isNew).toBe(false);
  });
});

describe('Summary settings REST client', () => {
  const response = {
    project_id: 7,
    auto_summary_enabled: false,
    min_time_minutes: 30,
    min_messages: 1,
  };

  beforeEach(() => localStorage.setItem('auth_token', 'settings-test-token'));

  it('reads settings for the project with session authentication', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: response });
    await expect(getSummarySettings(7)).resolves.toEqual({
      projectId: 7,
      autoSummaryEnabled: false,
      minTimeMinutes: 30,
      minMessages: 1,
    });
    expect(get).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/projects\/7\/summary\/settings$/),
      { headers: { Authorization: 'Bearer settings-test-token' } },
    );
  });

  it('sends all settings and returns the server values', async () => {
    const put = vi
      .spyOn(axios, 'put')
      .mockResolvedValue({ data: { ...response, min_messages: 2 } });
    await expect(
      updateSummarySettings(7, { autoSummaryEnabled: false, minTimeMinutes: 30, minMessages: 1 }),
    ).resolves.toMatchObject({ projectId: 7, minMessages: 2 });
    expect(put).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/projects\/7\/summary\/settings$/),
      response,
      { headers: { Authorization: 'Bearer settings-test-token' } },
    );
  });
});

describe('summarizeProject', () => {
  useRealApi();

  it('sends no body when no depth is chosen', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: RESPONSE });

    await summarizeProject(7);

    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/projects\/7\/summarize$/),
      undefined,
      expect.anything(),
    );
  });

  it('sends the depth when one is chosen', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: RESPONSE });

    await summarizeProject(7, 'detailed');

    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { depth: 'detailed' },
      expect.anything(),
    );
  });
});

describe('summaryFailure', () => {
  it.each([
    [404, 'missing-project'],
    [409, 'locked'],
    [413, 'window-too-large'],
    [422, 'invalid-request'],
    [429, 'throttled'],
    [502, 'generator-failed'],
    [503, 'not-connected'],
    [504, 'timeout'],
    [500, 'unknown'],
  ])('maps %i to %s', (status, kind) => {
    expect(summaryFailure(httpError(status)).kind).toBe(kind);
  });

  it('prefers the server sentence when the server sent one', () => {
    expect(summaryFailure(httpError(502, { detail: 'Generator returned nothing.' })).message).toBe(
      'Generator returned nothing.',
    );
  });

  it('ignores the array detail a 422 sends and keeps its own sentence', () => {
    const failure = summaryFailure(httpError(422, { detail: [{ msg: 'bad' }] }));

    expect(failure.kind).toBe('invalid-request');
    expect(failure.message).toBe('The summary request was rejected as invalid.');
  });

  it('reads Retry-After seconds on a 429', () => {
    expect(
      summaryFailure(httpError(429, undefined, { 'retry-after': '90' })).retryAfterSeconds,
    ).toBe(90);
  });

  it('tolerates a missing or unusable Retry-After', () => {
    expect(summaryFailure(httpError(429)).retryAfterSeconds).toBeUndefined();
    expect(
      summaryFailure(httpError(429, undefined, { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }))
        .retryAfterSeconds,
    ).toBeUndefined();
    expect(
      summaryFailure(httpError(429, undefined, { 'retry-after': '-5' })).retryAfterSeconds,
    ).toBeUndefined();
  });

  it('only ever attaches a delay to a throttled failure', () => {
    expect(
      summaryFailure(httpError(503, undefined, { 'retry-after': '30' })).retryAfterSeconds,
    ).toBeUndefined();
  });

  it('falls back to the error message when there is no response at all', () => {
    expect(summaryFailure(new Error('Network down')).message).toBe('Network down');
  });
});
