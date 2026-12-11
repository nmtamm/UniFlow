import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockGetSummary, mockSummarize, scenarioToMarkdown, setSummaryScript } from './summary.mock';
import { parseSummaryMarkdown } from '@/features/extraction/summaryMarkdown';
import { SCENARIOS } from '@/features/extraction/summaryScenarios';

// The mock only serves while the real API is off, which is the default for these tests.
const PROJECT = 1;

afterEach(() => vi.restoreAllMocks());

describe('scenarioToMarkdown', () => {
  it('emits headings the parser classifies the way the card expects', () => {
    const sections = parseSummaryMarkdown(scenarioToMarkdown(SCENARIOS.up_to_date));

    expect(sections.map((s) => [s.heading, s.kind])).toEqual([
      ['Overview', 'generic'],
      ['What the team agreed', 'agreed'],
      ['Still open', 'open'],
    ]);
  });

  it('writes key points as "**Title:** detail" bullets', () => {
    const [, agreed] = parseSummaryMarkdown(scenarioToMarkdown(SCENARIOS.up_to_date));
    const [first] = SCENARIOS.up_to_date.keyPoints;

    expect(agreed.items[0]).toEqual({ title: first.title, detail: first.detail });
  });

  it('omits the open section when a scenario has no unresolved issues', () => {
    const markdown = scenarioToMarkdown({ ...SCENARIOS.up_to_date, unresolvedIssues: [] });

    expect(markdown).not.toContain('Still open');
  });
});

describe('reading the stored summary', () => {
  it('returns a cached summary without calling the network', async () => {
    const get = vi.spyOn(axios, 'get');

    const summary = await mockGetSummary(PROJECT);

    expect(summary.reason).toBe('cached');
    expect(summary.is_new).toBe(false);
    expect(summary.summary).toContain('## Overview');
    expect(summary.latest_summarization_time).toBe('2026-10-21T14:30:00.000Z');
    expect(get).not.toHaveBeenCalled();
  });

  it('keeps working on the script where the generator is offline', async () => {
    setSummaryScript(PROJECT, 'not_connected');

    await expect(mockGetSummary(PROJECT)).resolves.toMatchObject({ reason: 'cached' });
  });
});

describe('summarizing', () => {
  it('reports up_to_date without touching the checkpoint', async () => {
    setSummaryScript(PROJECT, 'up_to_date');
    const before = await mockGetSummary(PROJECT);

    const result = await mockSummarize(PROJECT);

    expect(result.reason).toBe('up_to_date');
    expect(result.is_new).toBe(false);
    expect(result.new_messages_count).toBe(0);
    expect(result.latest_summarization_time).toBe(before.latest_summarization_time);
  });

  it('generates, moves the checkpoint and reports usage', async () => {
    setSummaryScript(PROJECT, 'new_gemini');
    const before = await mockGetSummary(PROJECT);

    const result = await mockSummarize(PROJECT);

    expect(result.reason).toBe('generated');
    expect(result.is_new).toBe(true);
    expect(result.new_messages_count).toBe(14);
    expect(result.model).toBe('Gemini 1.5 Flash');
    expect(result.tokens_used).toBeGreaterThan(0);
    expect(result.latest_summarization_time).not.toBe(before.latest_summarization_time);
    // The merged summary is what a later read returns.
    await expect(mockGetSummary(PROJECT)).resolves.toMatchObject({ summary: result.summary });
  });

  it('reports insufficient_messages and keeps the stored summary', async () => {
    setSummaryScript(PROJECT, 'few_messages');
    const before = await mockGetSummary(PROJECT);

    const result = await mockSummarize(PROJECT);

    expect(result.reason).toBe('insufficient_messages');
    expect(result.new_messages_count).toBe(3);
    expect(result.summary).toBe(before.summary);
  });

  it('rejects with a throttled failure carrying Retry-After when over quota', async () => {
    setSummaryScript(PROJECT, 'over_quota');

    await expect(mockSummarize(PROJECT)).rejects.toMatchObject({
      response: {
        status: 429,
        headers: expect.objectContaining({ 'retry-after': '300' }),
        data: { detail: expect.stringContaining('over its quota') },
      },
    });
  });

  it('rejects as not-connected when the generator is unwired', async () => {
    setSummaryScript(PROJECT, 'not_connected');

    await expect(mockSummarize(PROJECT)).rejects.toMatchObject({ response: { status: 503 } });
  });

  it("keeps each project's state separate", async () => {
    setSummaryScript(1, 'new_gemini');
    setSummaryScript(2, 'up_to_date');

    await expect(mockSummarize(1)).resolves.toMatchObject({ reason: 'generated' });
    await expect(mockSummarize(2)).resolves.toMatchObject({ reason: 'up_to_date' });
  });
});
