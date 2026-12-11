import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProjectSummary, summarizeProject, summaryFailure } from './summary';
import { scenarioToMarkdown, setSummaryScript } from './summary.mock';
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

    const summary = await getProjectSummary(PROJECT);

    expect(summary.reason).toBe('cached');
    expect(summary.isNew).toBe(false);
    expect(summary.markdown).toContain('## Overview');
    expect(summary.latestSummarizationTime).toBe('2026-10-21T14:30:00.000Z');
    expect(get).not.toHaveBeenCalled();
  });

  it('keeps working on the script where the generator is offline', async () => {
    setSummaryScript(PROJECT, 'not_connected');

    await expect(getProjectSummary(PROJECT)).resolves.toMatchObject({ reason: 'cached' });
  });
});

describe('summarizing', () => {
  it('reports up_to_date without touching the checkpoint', async () => {
    setSummaryScript(PROJECT, 'up_to_date');
    const before = await getProjectSummary(PROJECT);

    const result = await summarizeProject(PROJECT);

    expect(result.reason).toBe('up_to_date');
    expect(result.isNew).toBe(false);
    expect(result.newMessagesCount).toBe(0);
    expect(result.latestSummarizationTime).toBe(before.latestSummarizationTime);
  });

  it('generates, moves the checkpoint and reports usage', async () => {
    setSummaryScript(PROJECT, 'new_gemini');
    const before = await getProjectSummary(PROJECT);

    const result = await summarizeProject(PROJECT);

    expect(result.reason).toBe('generated');
    expect(result.isNew).toBe(true);
    expect(result.newMessagesCount).toBe(14);
    expect(result.model).toBe('Gemini 1.5 Flash');
    expect(result.tokensUsed).toBeGreaterThan(0);
    expect(result.latestSummarizationTime).not.toBe(before.latestSummarizationTime);
    // The merged summary is what a later read returns.
    await expect(getProjectSummary(PROJECT)).resolves.toMatchObject({ markdown: result.markdown });
  });

  it('reports insufficient_messages and keeps the stored summary', async () => {
    setSummaryScript(PROJECT, 'few_messages');
    const before = await getProjectSummary(PROJECT);

    const result = await summarizeProject(PROJECT);

    expect(result.reason).toBe('insufficient_messages');
    expect(result.newMessagesCount).toBe(3);
    expect(result.markdown).toBe(before.markdown);
  });

  it('rejects with a throttled failure carrying Retry-After when over quota', async () => {
    setSummaryScript(PROJECT, 'over_quota');

    const error = await summarizeProject(PROJECT).catch((e) => e);
    const failure = summaryFailure(error);

    expect(failure.kind).toBe('throttled');
    expect(failure.retryAfterSeconds).toBe(300);
    expect(failure.message).toContain('over its quota');
  });

  it('rejects as not-connected when the generator is unwired', async () => {
    setSummaryScript(PROJECT, 'not_connected');

    const error = await summarizeProject(PROJECT).catch((e) => e);

    expect(summaryFailure(error).kind).toBe('not-connected');
  });

  it("keeps each project's state separate", async () => {
    setSummaryScript(1, 'new_gemini');
    setSummaryScript(2, 'up_to_date');

    await expect(summarizeProject(1)).resolves.toMatchObject({ reason: 'generated' });
    await expect(summarizeProject(2)).resolves.toMatchObject({ reason: 'up_to_date' });
  });
});
