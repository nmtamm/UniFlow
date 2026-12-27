import { describe, expect, it } from 'vitest';
import {
  classifyHeading,
  extractLede,
  parseInline,
  parseSummaryMarkdown,
  sectionsFromScenario,
} from './summaryMarkdown';
import type { ScenarioState } from './summaryScenarios';

describe('summaryMarkdown helpers', () => {
  it('classifies agreed, open, and generic headings', () => {
    expect(classifyHeading('Open Risks & Blockers')).toBe('open');
    expect(classifyHeading('Key Decisions Agreed')).toBe('agreed');
    expect(classifyHeading('Background Notes')).toBe('generic');
  });

  it('splits bold inline tokens and keeps unmatched markers literal', () => {
    expect(parseInline('')).toEqual([]);
    expect(parseInline('Plain text')).toEqual([{ text: 'Plain text', bold: false }]);
    expect(parseInline('**A** and **B**!')).toEqual([
      { text: 'A', bold: true },
      { text: ' and ', bold: false },
      { text: 'B', bold: true },
      { text: '!', bold: false },
    ]);
    expect(parseInline('Unmatched **marker')).toEqual([
      { text: 'Unmatched **marker', bold: false },
    ]);
  });

  it('parses headings, titled bullets, plain bullets, bold-only bullets, and paragraphs', () => {
    expect(parseSummaryMarkdown(null)).toEqual([]);
    expect(parseSummaryMarkdown('   ')).toEqual([]);

    const md = [
      'Opening sentence',
      'continued on line two.',
      '',
      '## Key Decisions',
      '- **Auth:** Move to JWT tokens',
      '- **Cache** — Add Redis layer',
      '- **OnlyBold**',
      '- Plain bullet item',
      '',
      '## Open Questions',
      'Waiting on vendor reply.',
    ].join('\r\n');

    const sections = parseSummaryMarkdown(md);
    expect(sections).toHaveLength(3);
    expect(sections[0]).toEqual({
      kind: 'generic',
      heading: '',
      items: [],
      paragraphs: ['Opening sentence continued on line two.'],
    });
    expect(sections[1].kind).toBe('agreed');
    expect(sections[1].items).toEqual([
      { title: 'Auth', detail: 'Move to JWT tokens' },
      { title: 'Cache', detail: 'Add Redis layer' },
      { detail: 'OnlyBold' },
      { detail: 'Plain bullet item' },
    ]);
    expect(sections[2].kind).toBe('open');
    expect(sections[2].paragraphs).toEqual(['Waiting on vendor reply.']);
  });

  it('projects demo scenarios with and without unresolved issues', () => {
    const base = {
      keyPoints: [{ title: 'Release', detail: 'Shipped v2' }],
      unresolvedIssues: [],
    } as unknown as ScenarioState;

    const withoutOpen = sectionsFromScenario(base);
    expect(withoutOpen).toHaveLength(1);
    expect(withoutOpen[0].kind).toBe('agreed');

    const withOpen = sectionsFromScenario({
      ...base,
      unresolvedIssues: ['Pending QA sign-off'],
    });
    expect(withOpen).toHaveLength(2);
    expect(withOpen[1].kind).toBe('open');
    expect(withOpen[1].items).toEqual([{ detail: 'Pending QA sign-off' }]);
  });

  it('extracts lede sentence from Overview or pre-heading paragraph only', () => {
    expect(extractLede([])).toEqual({ headline: '', sections: [] });

    const nonLede = [{ kind: 'agreed' as const, heading: 'Decisions', items: [], paragraphs: ['Body'] }];
    expect(extractLede(nonLede)).toEqual({ headline: '', sections: nonLede });

    const overviewOnly = [{ kind: 'generic' as const, heading: 'Overview', items: [], paragraphs: ['Main lede'] }];
    expect(extractLede(overviewOnly)).toEqual({ headline: 'Main lede', sections: [] });

    const overviewWithRest = [
      { kind: 'generic' as const, heading: 'TL;DR', items: [], paragraphs: ['Lead', 'Follow-up'] },
      { kind: 'open' as const, heading: 'Risks', items: [], paragraphs: [] },
    ];
    expect(extractLede(overviewWithRest)).toEqual({
      headline: 'Lead',
      sections: [
        { kind: 'generic', heading: 'TL;DR', items: [], paragraphs: ['Follow-up'] },
        { kind: 'open', heading: 'Risks', items: [], paragraphs: [] },
      ],
    });
  });
});
