import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@/types';
import { SummarizeButton, SummaryCard } from './SummaryCard';
import { SCENARIOS, formatSyncTime } from '@/test/fixtures/summaryScenarios';
import type { SummaryScreen } from './useSummaryScreen';

afterEach(() => vi.restoreAllMocks());

const mockProject: Project = {
  id: 1,
  name: 'CS300_Project',
  shortName: 'CS300',
  platform: 'Discord',
  channel: '#general',
  description: 'Software Elements Project',
  purposes: ['Architecture', 'Implementation'],
  tone: 'klein',
};

const SAMPLE_MARKDOWN = [
  '# Sprint 1 Summary',
  '',
  'Sprint scope agreed with the team.',
  'Enter username $\\rightarrow$ backend verification',
  '',
  '## Key Decisions',
  '- **Architecture:** adopt view 1',
  '- **Database:** keep SQL Server triggers',
  '',
  '## Open Questions',
  '> Who owns deploys?',
  '',
  '| Owner | Item | Status |',
  '| --- | --- | --- |',
  '| Alex | Task board | Done |',
].join('\n');

function createMockScreen(overrides: Partial<SummaryScreen> = {}): SummaryScreen {
  const state = SCENARIOS.up_to_date;
  return {
    project: mockProject,
    isAll: false,
    markdown: SAMPLE_MARKDOWN,
    latestTime: formatSyncTime(state.latestTime),
    model: state.model,
    hasSummary: true,
    isLoading: false,
    summaryStatus: null,
    failure: null,
    summarize: vi.fn(),
    checkpoints: [],
    selectedCheckpointId: null,
    selectCheckpoint: vi.fn(),
    searchQuery: '',
    setSearchQuery: vi.fn(),
    ...overrides,
  };
}

describe('SummaryCard', () => {
  it('shows a retryable API error rather than an empty summary when checkpoints fail', async () => {
    const retry = vi.fn();
    render(<SummaryCard screen={createMockScreen({ checkpointsError: true, retryCheckpoints: retry, markdown: null, hasSummary: false })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load saved summaries.');
    expect(screen.queryByText('No summary yet')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('renders the empty state when no project is selected', () => {
    render(<SummaryCard screen={createMockScreen({ project: null })} />);

    expect(screen.getByRole('heading', { name: 'Nothing to summarize yet' })).toBeInTheDocument();
    expect(screen.getByText(/the AI summary will appear here/i)).toBeInTheDocument();
  });

  it('renders the markdown document with GFM headings, lists, blockquotes, and tables', () => {
    render(<SummaryCard screen={createMockScreen()} />);

    expect(screen.queryByText('summary.md')).not.toBeInTheDocument();
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();

    const doc = screen.getByRole('article', { name: 'AI summary document' });
    expect(within(doc).getByRole('heading', { level: 1, name: 'Sprint 1 Summary' })).toBeVisible();
    expect(within(doc).getByRole('heading', { level: 2, name: 'Key Decisions' })).toBeVisible();
    expect(within(doc).getByText('Architecture:')).toBeVisible();
    expect(within(doc).getByText(/adopt view 1/)).toBeVisible();
    expect(within(doc).getByText('Who owns deploys?')).toBeVisible();
    expect(within(doc).getByRole('table')).toBeVisible();
    expect(within(doc).getByRole('cell', { name: 'Task board' })).toBeVisible();
  });

  it('renders an inline LaTeX arrow and preserves the source in Raw mode', async () => {
    const user = userEvent.setup();
    render(<SummaryCard screen={createMockScreen()} />);
    const doc = screen.getByRole('article', { name: 'AI summary document' });
    expect(doc.querySelector('p .katex-html')).toHaveTextContent('→');
    await user.click(screen.getByRole('button', { name: 'Raw' }));
    expect(screen.getByLabelText('Raw markdown').textContent).toBe(SAMPLE_MARKDOWN);
  });

  it('renders a multiline display formula with a fraction', () => {
    const markdown = '$$\n\\frac{a}{b}\n$$';
    const { container } = render(<SummaryCard screen={createMockScreen({ markdown })} />);
    expect(container.querySelector('.katex-display math mfrac')).toHaveTextContent('ab');
  });

  it('keeps malformed LaTeX readable and renders the next formula', () => {
    const markdown = '$\\frac{a$ then $x^2$';
    const { container } = render(<SummaryCard screen={createMockScreen({ markdown })} />);
    expect(container.querySelector('.katex-error')).toHaveTextContent('\\frac{a');
    expect(container.querySelector('math msup')).toHaveTextContent('x2');
  });

  it('keeps dollar expressions literal in inline and fenced code', () => {
    const markdown = '`$x$`\n\n```text\n$y$\n```';
    const { container } = render(<SummaryCard screen={createMockScreen({ markdown })} />);
    expect(container.querySelector('p code')).toHaveTextContent('$x$');
    expect(container.querySelector('pre code')).toHaveTextContent('$y$');
    expect(container.querySelector('.katex')).toBeNull();
  });

  it('switches between Rendered and Raw markdown modes', async () => {
    const user = userEvent.setup();
    render(<SummaryCard screen={createMockScreen()} />);

    expect(screen.getByRole('article', { name: 'AI summary document' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Raw' }));
    expect(screen.queryByRole('article', { name: 'AI summary document' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Raw markdown')).toHaveTextContent('# Sprint 1 Summary');

    await user.click(screen.getByRole('button', { name: 'Rendered' }));
    expect(screen.getByRole('article', { name: 'AI summary document' })).toBeVisible();
  });

  it('copies raw markdown to clipboard and triggers .md download', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const createObjectURL = vi.fn().mockReturnValue('blob:summary');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    render(<SummaryCard screen={createMockScreen()} />);

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(SAMPLE_MARKDOWN);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Download .md' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:summary');
  });

  it('displays (All) suffix when isAll scope is active', () => {
    render(<SummaryCard screen={createMockScreen({ isAll: true })} />);
    expect(screen.getByText('CS300_Project (All)')).toBeInTheDocument();
  });

  it('renders active summarization indicator and aria-busy when summarizing', () => {
    const { container } = render(
      <SummaryCard screen={createMockScreen({ summaryStatus: 'processing' })} />,
    );
    expect(screen.getByText('Summarizing new messages…')).toBeInTheDocument();
    expect(container.querySelector('.summary-card')).toHaveAttribute('aria-busy', 'true');
  });

  it('keeps the saved markdown visible when a failure or throttle occurs', () => {
    render(
      <SummaryCard
        screen={createMockScreen({
          failure: {
            kind: 'throttled',
            message: 'Summaries are rate limited right now.',
            retryAfterSeconds: 90,
          },
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Summaries are rate limited right now.');
    expect(screen.getByRole('heading', { level: 1, name: 'Sprint 1 Summary' })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Demo scenario' })).not.toBeInTheDocument();
  });

  it('invites a first run when the project has no summary yet and hides document actions', () => {
    render(<SummaryCard screen={createMockScreen({ markdown: null, hasSummary: false })} />);

    expect(
      screen.getByText(/No summary has been generated for this project yet/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('toolbar', { name: 'Markdown document actions' }),
    ).not.toBeInTheDocument();
  });

  it('shows a loading state while the stored summary is read', () => {
    render(<SummaryCard screen={createMockScreen({ isLoading: true })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the saved summary…');
  });

  it('omits status banner when summary is idle and up to date', () => {
    const { container } = render(<SummaryCard screen={createMockScreen({ summaryStatus: null })} />);
    expect(container.querySelector('.summary-sync-banner')).toBeNull();
  });

  it('runs summarization on click', async () => {
    const screenState = createMockScreen();
    render(<SummarizeButton screen={screenState} />);

    const btn = screen.getByRole('button', { name: 'Summarize' });
    await userEvent.click(btn);
    expect(screenState.summarize).toHaveBeenCalledTimes(1);
  });

  it('blocks while summarizing', async () => {
    const summarize = vi.fn();
    render(
      <SummarizeButton screen={createMockScreen({ summaryStatus: 'processing', summarize })} />,
    );

    const button = screen.getByRole('button', { name: 'Summarizing…' });
    expect(button).toBeDisabled();
    await userEvent.click(button).catch(() => undefined);
    expect(summarize).not.toHaveBeenCalled();
  });

  it('displays Generation failed status when summaryStatus is failed', () => {
    render(<SummaryCard screen={createMockScreen({ summaryStatus: 'failed' })} />);
    expect(
      screen.getByText('Generation failed', { selector: '.summary-sync-state' }),
    ).toBeInTheDocument();
  });

  it('keeps Copy button label when clipboard write fails', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error('Clipboard denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<SummaryCard screen={createMockScreen()} />);
    await user.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith(SAMPLE_MARKDOWN);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
  });

  it('renders Markdown links with target="_blank" and rel="noopener noreferrer"', () => {
    render(
      <SummaryCard
        screen={createMockScreen({
          markdown: 'See [API docs](https://example.com/docs) for details.',
        })}
      />,
    );

    const link = screen.getByRole('link', { name: 'API docs' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('returns null from SummarizeButton when no project is selected', () => {
    const { container } = render(<SummarizeButton screen={createMockScreen({ project: null })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('slugifies special characters in project name when downloading .md', async () => {
    const user = userEvent.setup();
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn().mockReturnValue('blob:slug'),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const appendSpy = vi.spyOn(document.body, 'appendChild');

    render(
      <SummaryCard
        screen={createMockScreen({
          project: { ...mockProject, name: 'My Project / v2!' },
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Download .md' }));
    const anchor = appendSpy.mock.calls.find(([node]) => node instanceof HTMLAnchorElement)?.[0] as
      HTMLAnchorElement | undefined;
    expect(anchor?.download).toBe('my-project-v2-summary.md');
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('hides the unrelated document when checkpoint search matches zero checkpoints', async () => {
    const user = userEvent.setup();
    const setSearchQuery = vi.fn();

    render(
      <SummaryCard
        screen={createMockScreen({
          checkpoints: [
            {
              id: 1,
              projectId: 1,
              checkpoint: '2026-10-21T14:30:00Z',
              summary: SAMPLE_MARKDOWN,
              isLatest: true,
            },
          ],
          selectedCheckpointId: 1,
          searchQuery: 'nonexistent-topic',
          setSearchQuery,
        })}
      />,
    );

    expect(
      screen.getByText('No matching checkpoints found for "nonexistent-topic".'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'AI summary document' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('toolbar', { name: 'Markdown document actions' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all checkpoints' }));
    expect(setSearchQuery).toHaveBeenCalledWith('');
  });
});
