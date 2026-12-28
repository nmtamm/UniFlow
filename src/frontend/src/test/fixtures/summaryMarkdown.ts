// The one shape the AI summary card renders. Both the demo scenarios and the real backend's
// Markdown normalize into this, so the card has a single rendering path.
import type { ScenarioState } from './summaryScenarios';

export type SummarySectionKind = 'agreed' | 'open' | 'generic';

export interface SummaryItem {
  /** Lead-in produced by a `**Title:** detail` bullet. Absent for a plain bullet. */
  title?: string;
  detail: string;
}

export interface SummarySection {
  kind: SummarySectionKind;
  /** Empty for content that appeared before any heading. */
  heading: string;
  items: SummaryItem[];
  paragraphs: string[];
}

/** A run of text, flagged when it was wrapped in `**` markers. */
export interface InlineToken {
  text: string;
  bold: boolean;
}

const AGREED = /decision|agreed|agreement|key point|highlight/i;
const OPEN = /open|unresolved|outstanding|risk|blocker|pending|question|monitor/i;

/** Vision feature 3 asks for decisions and unresolved issues to read differently, so we tell them apart. */
export function classifyHeading(heading: string): SummarySectionKind {
  if (OPEN.test(heading)) return 'open';
  if (AGREED.test(heading)) return 'agreed';
  return 'generic';
}

/** Splits `**bold**` runs out of a line. Unmatched `**` stays as literal text. */
export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /\*\*(.+?)\*\*/g;
  let index = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    if (match.index > index) tokens.push({ text: text.slice(index, match.index), bold: false });
    tokens.push({ text: match[1], bold: true });
    index = match.index + match[0].length;
    match = pattern.exec(text);
  }
  if (index < text.length) tokens.push({ text: text.slice(index), bold: false });
  return tokens.filter(({ text: value }) => value !== '');
}

const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
/** `**Title:** detail`, `**Title**: detail` and `**Title** — detail` all split the same way. */
const TITLED_BULLET = /^\*\*(.+?)\*\*\s*[:—–-]?\s*(.*)$/;

/** Trailing separators appear either inside the bold run (`**Title:**`) or after it (`**Title**:`). */
const TRAILING_SEPARATOR = /[\s:\u2014\u2013-]+$/;

function toItem(raw: string): SummaryItem {
  const titled = TITLED_BULLET.exec(raw.trim());
  if (titled) {
    const [, title, detail] = titled;
    const cleanTitle = title.replace(TRAILING_SEPARATOR, '').trim();
    // A bullet that is nothing but a bold run has no detail to separate out.
    if (detail.trim() && cleanTitle) return { title: cleanTitle, detail: detail.trim() };
    return { detail: cleanTitle || title.trim() };
  }
  return { detail: raw.trim() };
}

function emptySection(heading: string): SummarySection {
  return { kind: classifyHeading(heading), heading, items: [], paragraphs: [] };
}

/**
 * Parses the Markdown subset the summary backend emits: `##` headings, `-` bullets and `**bold**`.
 * Anything else is kept as plain paragraph text rather than being dropped or shown as raw syntax.
 */
export function parseSummaryMarkdown(markdown: string | null | undefined): SummarySection[] {
  if (!markdown || !markdown.trim()) return [];

  const sections: SummarySection[] = [];
  let current = emptySection('');
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      current.paragraphs.push(paragraph.join(' ').trim());
      paragraph = [];
    }
  };
  const flushSection = () => {
    flushParagraph();
    if (current.heading || current.items.length || current.paragraphs.length) {
      sections.push(current);
    }
  };

  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const heading = HEADING.exec(line);
    if (heading) {
      flushSection();
      current = emptySection(heading[1].trim());
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      flushParagraph();
      if (bullet[1].trim()) current.items.push(toItem(bullet[1]));
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    paragraph.push(line.trim());
  }
  flushSection();

  return sections;
}

/** Projects a demo scenario onto the same shape, so the card renders both identically. */
export function sectionsFromScenario(state: ScenarioState): SummarySection[] {
  const sections: SummarySection[] = [];
  sections.push({
    kind: 'agreed',
    heading: 'What the team agreed',
    items: state.keyPoints.map(({ title, detail }) => ({ title, detail })),
    paragraphs: [],
  });
  if (state.unresolvedIssues.length) {
    sections.push({
      kind: 'open',
      heading: 'Still open',
      items: state.unresolvedIssues.map((detail) => ({ detail })),
      paragraphs: [],
    });
  }
  return sections;
}

/** Headings whose first paragraph reads as the lede rather than as section content. */
const LEDE = /^(overview|summary|tl;?dr)$/i;

/**
 * Pulls the opening sentence out to use as the card's headline.
 * The backend has no separate title field, so the lede comes from an `## Overview` section or from
 * text that appeared before any heading.
 */
export function extractLede(sections: SummarySection[]): {
  headline: string;
  sections: SummarySection[];
} {
  const [first, ...rest] = sections;
  if (!first || !first.paragraphs.length) return { headline: '', sections };
  if (first.heading && !LEDE.test(first.heading)) return { headline: '', sections };

  const [headline, ...paragraphs] = first.paragraphs;
  const trimmed: SummarySection = { ...first, paragraphs };
  const keep = trimmed.items.length || trimmed.paragraphs.length;
  return { headline, sections: keep ? [trimmed, ...rest] : rest };
}
