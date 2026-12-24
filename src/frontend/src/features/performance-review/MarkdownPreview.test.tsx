import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownPreview } from './MarkdownPreview';

describe('MarkdownPreview', () => {
  it('renders headings, horizontal rules, and respects framed/unframed modes', () => {
    const { container, rerender } = render(
      <MarkdownPreview text={'# Title\n## Section\n### Subsection\n\n---\n\nBody paragraph'} />,
    );

    expect(container.querySelector('.md-preview-box')).toBeInTheDocument();
    expect(container.querySelector('.md-preview-box.unframed')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Title' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Section' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Subsection' })).toBeInTheDocument();
    expect(container.querySelector('hr')).toBeInTheDocument();
    expect(screen.getByText('Body paragraph')).toBeInTheDocument();

    rerender(<MarkdownPreview framed={false} text="Plain body" />);
    expect(container.querySelector('.md-preview-box.unframed')).toBeInTheDocument();
  });

  it('renders inline bold, italic, strikethrough, and inline code', () => {
    const { container } = render(
      <MarkdownPreview
        text={'**Bold text**, *italic text*, *"okk"*, ~~deprecated~~, and `npm test`.'}
      />,
    );

    expect(container.querySelector('strong')?.textContent).toBe('Bold text');
    const italics = Array.from(container.querySelectorAll('em')).map((el) => el.textContent);
    expect(italics).toEqual(['italic text', '"okk"']);
    expect(container.querySelector('del')?.textContent).toBe('deprecated');
    expect(container.querySelector('code')?.textContent).toBe('npm test');
  });

  it('renders unordered (* and -) and ordered (1., 2.) lists properly', () => {
    const { container } = render(
      <MarkdownPreview
        text={[
          '* **Completion Rate:** 100%',
          '* **On-Time Rate:** 75%',
          '',
          '- Dash bullet one',
          '- Dash bullet two',
          '',
          '1. First',
          '2. Second',
        ].join('\n')}
      />,
    );

    const unorderedLists = container.querySelectorAll('ul');
    expect(unorderedLists).toHaveLength(2);
    expect(unorderedLists[0].querySelectorAll('li')).toHaveLength(2);
    expect(unorderedLists[1].querySelectorAll('li')).toHaveLength(2);

    const orderedList = container.querySelector('ol');
    expect(orderedList).toBeInTheDocument();
    const orderedItems = Array.from(orderedList?.querySelectorAll('li') ?? []).map(
      (li) => li.textContent,
    );
    expect(orderedItems).toEqual(['First', 'Second']);
  });

  it('renders blockquotes, fenced code blocks, and scrollable GFM tables', () => {
    const { container } = render(
      <MarkdownPreview
        text={[
          '> Delivered ahead of schedule.',
          '',
          '```ts',
          'const weight = 3;',
          '```',
          '',
          '| Metric | Value |',
          '| --- | --- |',
          '| Completion | 100% |',
          '| On-Time | 75% |',
        ].join('\n')}
      />,
    );

    expect(container.querySelector('blockquote')?.textContent?.trim()).toBe(
      'Delivered ahead of schedule.',
    );
    expect(container.querySelector('pre code')?.textContent?.trim()).toBe('const weight = 3;');

    const tableWrap = container.querySelector('.md-preview-table-wrap');
    expect(tableWrap).toBeInTheDocument();
    expect(tableWrap?.querySelectorAll('thead th')).toHaveLength(2);
    expect(tableWrap?.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('opens links safely in a new tab and escapes raw HTML (XSS protection)', () => {
    const { container } = render(
      <MarkdownPreview
        text={
          'See [UniFlow](https://example.com) and <u>underline</u> <script>alert(1)</script>.'
        }
      />,
    );

    const link = screen.getByRole('link', { name: 'UniFlow' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    // Raw HTML tags must not be mounted as live DOM elements
    expect(container.querySelector('u')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<u>underline</u>');
  });
});
