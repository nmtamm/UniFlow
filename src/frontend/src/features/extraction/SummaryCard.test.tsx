import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@/types';
import { SummarizeButton, SummaryCard } from './SummaryCard';
import { SCENARIOS, formatSyncTime } from './summaryScenarios';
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
    isLive: false,
    markdown: SAMPLE_MARKDOWN,
    latestTime: formatSyncTime(state.latestTime),
    model: state.model,
    newMessagesCount: state.newMessagesCount,
    hasNew: state.newMessagesCount > 0,
    hasSummary: true,
    isLoading: false,
    isSummarizing: false,
    reason: null,
    failure: null,
    retrySeconds: 0,
    activeScript: 'up_to_date',
    settings: {
      cooldownMinutes: 30,
      minNewMessages: 10,
    },
    summarize: vi.fn(),
    selectScript: vi.fn(),
    checkpoints: [],
    selectedCheckpointId: null,
    selectCheckpoint: vi.fn(),
    searchQuery: '',
    setSearchQuery: vi.fn(),
    isCheckpointsLoading: false,
    ...overrides,
  };
}

describe('SummaryCard', () => {
  it('renders the empty state when no project is selected', () => {
    render(<SummaryCard screen={createMockScreen({ project: null })} />);

    expect(screen.getByRole('heading', { name: 'Nothing to summarize yet' })).toBeInTheDocument();
    expect(screen.getByText(/the AI summary will appear here/i)).toBeInTheDocument();
  });

  it('renders the markdown document with GFM headings, lists, blockquotes, and tables', () => {
    render(<SummaryCard screen={createMockScreen()} />);

    expect(screen.getByText('summary.md')).toBeInTheDocument();
    expect(screen.getByText('CS300_Project')).toBeInTheDocument();
    expect(screen.getByText('Oct 21 at 14:30')).toBeInTheDocument();
    expect(screen.getByText('Up to date', { selector: '.summary-sync-state' })).toBeInTheDocument();

    const doc = screen.getByRole('article', { name: 'AI summary document' });
    expect(within(doc).getByRole('heading', { level: 1, name: 'Sprint 1 Summary' })).toBeVisible();
    expect(within(doc).getByRole('heading', { level: 2, name: 'Key Decisions' })).toBeVisible();
    expect(within(doc).getByText('Architecture:')).toBeVisible();
    expect(within(doc).getByText(/adopt view 1/)).toBeVisible();
    expect(within(doc).getByText('Who owns deploys?')).toBeVisible();
    expect(within(doc).getByRole('table')).toBeVisible();
    expect(within(doc).getByRole('cell', { name: 'Task board' })).toBeVisible();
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
    const { container } = render(<SummaryCard screen={createMockScreen({ isSummarizing: true })} />);
    expect(screen.getByText('Summarizing new messages…')).toBeInTheDocument();
    expect(container.querySelector('.summary-card')).toHaveAttribute('aria-busy', 'true');
  });

  it('renders new message count in sync indicator when new messages are available', () => {
    render(<SummaryCard screen={createMockScreen({ hasNew: true, newMessagesCount: 14 })} />);
    expect(screen.getByText('14 new messages since the last summary')).toBeInTheDocument();
  });

  it('keeps the saved markdown visible when a failure or throttle occurs', () => {
    render(
      <SummaryCard
        screen={createMockScreen({
          isLive: true,
          failure: {
            kind: 'throttled',
            message: 'Summaries are rate limited right now.',
            retryAfterSeconds: 90,
          },
          retrySeconds: 90,
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('You can try again in 1m 30s.');
    expect(screen.getByRole('heading', { level: 1, name: 'Sprint 1 Summary' })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Demo scenario' })).not.toBeInTheDocument();
  });

  it('explains an insufficient_messages outcome', () => {
    render(
      <SummaryCard
        screen={createMockScreen({
          isLive: true,
          reason: 'insufficient_messages',
          newMessagesCount: 3,
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Not enough new messages yet.');
    expect(screen.getByRole('status')).toHaveTextContent('counted 3');
  });

  it('invites a first run when the project has no summary yet and hides document actions', () => {
    render(
      <SummaryCard screen={createMockScreen({ isLive: true, markdown: null, hasSummary: false })} />,
    );

    expect(
      screen.getByText(/No summary has been generated for this project yet/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Markdown document actions' })).not.toBeInTheDocument();
  });

  it('shows a loading state while the stored summary is read', () => {
    render(<SummaryCard screen={createMockScreen({ isLive: true, isLoading: true })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the saved summary…');
  });

  it('omits the timestamp before the first summary exists', () => {
    const { container } = render(
      <SummaryCard screen={createMockScreen({ isLive: true, latestTime: '' })} />,
    );
    expect(container.querySelector('.summary-meta-time')).toBeNull();
  });

  it('triggers selectScript when clicking scenario demo buttons in DEV mode', async () => {
    const screenState = createMockScreen();
    render(<SummaryCard screen={screenState} />);

    await userEvent.click(screen.getByRole('button', { name: '14 new messages' }));
    expect(screenState.selectScript).toHaveBeenCalledWith('new_gemini');
  });
  it('renders checkpoints carousel and allows selecting past checkpoints', async () => {
    const user = userEvent.setup();
    const selectCheckpoint = vi.fn();
    const checkpoints = [
      {
        id: 1,
        projectId: 1,
        checkpoint: '2026-10-07T14:30:00Z',
        summary: '# Oct 7 Summary\nInitial kick-off notes.',
        isLatest: false,
      },
      {
        id: 2,
        projectId: 1,
        checkpoint: '2026-10-14T14:30:00Z',
        summary: '# Oct 14 Summary\nSecond week progress.',
        isLatest: true,
      },
    ];

    render(
      <SummaryCard
        screen={createMockScreen({
          checkpoints,
          selectedCheckpointId: 2,
          selectCheckpoint,
        })}
      />,
    );

    expect(screen.getByRole('region', { name: 'Historical checkpoints' })).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
    expect(screen.getAllByText('Latest').length).toBeGreaterThanOrEqual(1);

    const firstCard = screen.getByRole('button', { name: /Checkpoint #1/i });
    await user.click(firstCard);
    expect(selectCheckpoint).toHaveBeenCalledWith(checkpoints[0]);
  });
});

describe('SummarizeButton', () => {
  it('returns null when project is null', () => {
    const { container } = render(<SummarizeButton screen={createMockScreen({ project: null })} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders Check for new messages when hasNew is false and handles click', async () => {
    const screenState = createMockScreen({ hasNew: false });
    render(<SummarizeButton screen={screenState} />);

    const btn = screen.getByRole('button', { name: 'Check for new messages' });
    await userEvent.click(btn);
    expect(screenState.summarize).toHaveBeenCalledTimes(1);
  });

  it('renders Summarize N new messages when hasNew is true', () => {
    render(<SummarizeButton screen={createMockScreen({ hasNew: true, newMessagesCount: 14 })} />);
    expect(screen.getByRole('button', { name: 'Summarize 14 new messages' })).toBeInTheDocument();
  });

  it('blocks and counts down while throttled', async () => {
    const summarize = vi.fn();
    render(
      <SummarizeButton
        screen={createMockScreen({ isLive: true, retrySeconds: 90, summarize })}
      />,
    );

    const button = screen.getByRole('button', { name: 'Retry in 1m 30s' });
    expect(button).toBeDisabled();
    await userEvent.click(button).catch(() => undefined);
    expect(summarize).not.toHaveBeenCalled();
  });
});
