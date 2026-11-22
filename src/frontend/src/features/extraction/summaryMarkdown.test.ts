import { describe, expect, it } from 'vitest';
import {
  classifyHeading,
  extractLede,
  parseInline,
  parseSummaryMarkdown,
  sectionsFromScenario,
} from './summaryMarkdown';
import { SCENARIOS } from './summaryScenarios';

describe('parseInline', () => {
  it('splits bold runs out of surrounding text', () => {
    expect(parseInline('plain **bold** tail')).toEqual([
      { text: 'plain ', bold: false },
      { text: 'bold', bold: true },
      { text: ' tail', bold: false },
    ]);
  });

  it('keeps an unmatched marker as literal text', () => {
    expect(parseInline('two ** stars')).toEqual([{ text: 'two ** stars', bold: false }]);
  });

  it('returns nothing for an empty string', () => {
    expect(parseInline('')).toEqual([]);
  });
});

describe('classifyHeading', () => {
  it('recognises decisions and open items, and defaults to generic', () => {
    expect(classifyHeading('Key Decisions')).toBe('agreed');
    expect(classifyHeading('Unresolved issues')).toBe('open');
    expect(classifyHeading('Open questions')).toBe('open');
    expect(classifyHeading('Attendance')).toBe('generic');
  });
});

describe('parseSummaryMarkdown', () => {
  it('returns nothing for empty input', () => {
    expect(parseSummaryMarkdown(null)).toEqual([]);
    expect(parseSummaryMarkdown(undefined)).toEqual([]);
    expect(parseSummaryMarkdown('   ')).toEqual([]);
  });

  it('splits headings into classified sections', () => {
    const sections = parseSummaryMarkdown(
      '## Overview\nSprint scope agreed.\n\n## Key Decisions\n- Ship the board first\n\n## Open questions\n- Who owns deploys?',
    );

    expect(sections.map((s) => [s.heading, s.kind])).toEqual([
      ['Overview', 'generic'],
      ['Key Decisions', 'agreed'],
      ['Open questions', 'open'],
    ]);
    expect(sections[0].paragraphs).toEqual(['Sprint scope agreed.']);
    expect(sections[1].items).toEqual([{ detail: 'Ship the board first' }]);
  });

  it('splits a "**Title:** detail" bullet into a title and a detail', () => {
    const [section] = parseSummaryMarkdown('## Key Decisions\n- **Architecture:** adopt view 1');

    expect(section.items).toEqual([{ title: 'Architecture', detail: 'adopt view 1' }]);
  });

  it('treats a bullet that is only bold as a plain detail', () => {
    const [section] = parseSummaryMarkdown('## Notes\n- **Just emphasis**');

    expect(section.items).toEqual([{ detail: 'Just emphasis' }]);
  });

  it('accepts -, * and + bullets', () => {
    const [section] = parseSummaryMarkdown('## Notes\n- one\n* two\n+ three');

    expect(section.items.map((i) => i.detail)).toEqual(['one', 'two', 'three']);
  });

  it('keeps unrecognised lines as paragraph text rather than dropping them', () => {
    const [section] = parseSummaryMarkdown('## Notes\n> quoted line\n| a | b |');

    expect(section.items).toEqual([]);
    expect(section.paragraphs).toEqual(['> quoted line | a | b |']);
  });

  it('keeps content that appears before any heading', () => {
    const [section] = parseSummaryMarkdown('Loose opening line.\n\n## Later');

    expect(section.heading).toBe('');
    expect(section.paragraphs).toEqual(['Loose opening line.']);
  });

  it('separates paragraphs on blank lines and tolerates CRLF', () => {
    const [section] = parseSummaryMarkdown('## Notes\r\nfirst\r\n\r\nsecond');

    expect(section.paragraphs).toEqual(['first', 'second']);
  });
});

describe('extractLede', () => {
  it('lifts the first paragraph of an Overview section into the headline', () => {
    const { headline, sections } = extractLede(
      parseSummaryMarkdown('## Overview\nSprint scope agreed.\n\n## Key Decisions\n- Ship it'),
    );

    expect(headline).toBe('Sprint scope agreed.');
    // The now-empty Overview section is dropped rather than rendered as a blank block.
    expect(sections.map((s) => s.heading)).toEqual(['Key Decisions']);
  });

  it('lifts unheaded opening text into the headline', () => {
    const { headline, sections } = extractLede(parseSummaryMarkdown('Opening line.\n\n## Rest'));

    expect(headline).toBe('Opening line.');
    expect(sections.map((s) => s.heading)).toEqual(['Rest']);
  });

  it('keeps an Overview section that still has content left', () => {
    const { headline, sections } = extractLede(
      parseSummaryMarkdown('## Overview\nLede.\n\nSecond paragraph.'),
    );

    expect(headline).toBe('Lede.');
    expect(sections[0].paragraphs).toEqual(['Second paragraph.']);
  });

  it('leaves a non-lede first section alone', () => {
    const parsed = parseSummaryMarkdown('## Key Decisions\nSomething.');
    const { headline, sections } = extractLede(parsed);

    expect(headline).toBe('');
    expect(sections).toEqual(parsed);
  });
});

describe('sectionsFromScenario', () => {
  it('maps a demo scenario onto the same shape the markdown produces', () => {
    const sections = sectionsFromScenario(SCENARIOS.up_to_date);

    expect(sections[0].kind).toBe('agreed');
    expect(sections[0].heading).toBe('What the team agreed');
    expect(sections[0].items.length).toBe(SCENARIOS.up_to_date.keyPoints.length);
    expect(sections[0].items[0]).toHaveProperty('title');
  });

  it('omits the open section when the scenario has no unresolved issues', () => {
    const sections = sectionsFromScenario({ ...SCENARIOS.up_to_date, unresolvedIssues: [] });

    expect(sections.map((s) => s.kind)).toEqual(['agreed']);
  });
});
