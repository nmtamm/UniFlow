import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Project } from '@/types';
import { SummarizeButton, SummaryCard } from './SummaryCard';
import { extractLede, parseSummaryMarkdown, sectionsFromScenario } from './summaryMarkdown';
import { SCENARIOS, formatSyncTime, type ScenarioState } from './summaryScenarios';
import type { SummaryScreen } from './useSummaryScreen';

const mockProject: Project = {
  id: 'CS300_Project',
  name: 'CS300_Project',
  shortName: 'CS300',
  platform: 'Discord',
  channel: '#general',
  description: 'Software Elements Project',
  purposes: ['Architecture', 'Implementation'],
  tone: 'klein',
};

/** `summary` stays accepted so these cases read as "this scenario, rendered". */
type MockOptions = Partial<SummaryScreen> & { summary?: ScenarioState };

function createMockScreen({ summary, ...overrides }: MockOptions = {}): SummaryScreen {
  const state = summary ?? SCENARIOS.up_to_date;
  return {
    project: mockProject,
    isAll: false,
    isLive: false,
    sections: sectionsFromScenario(state),
    headline: state.synthesisTitle,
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
    ...overrides,
  };
}

describe('SummaryCard', () => {
  it('renders the empty state when no project is selected', () => {
    const screenState = createMockScreen({ project: null });
    render(<SummaryCard screen={screenState} />);

    expect(screen.getByRole('heading', { name: 'Nothing to summarize yet' })).toBeInTheDocument();
    expect(screen.getByText(/the AI summary will appear here/i)).toBeInTheDocument();
    expect(screen.queryByText(/and its deadlines/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Deadlines from the chat/i)).not.toBeInTheDocument();
  });

  it('renders the single-column insight stack layout when up to date', () => {
    const screenState = createMockScreen();
    render(<SummaryCard screen={screenState} />);

    // Meta chip strip
    expect(screen.getByText('AI Summary')).toBeInTheDocument();
    expect(screen.getByText('CS300_Project')).toBeInTheDocument();
    expect(screen.getByText('Oct 21 at 14:30')).toBeInTheDocument();

    // Clean sync status
    expect(screen.getByText('Up to date', { selector: '.summary-sync-state' })).toBeInTheDocument();

    // Synthesis headline
    expect(
      screen.getByRole('heading', {
        name: 'Sprint 1 architecture realigned and the team is ready to build',
      }),
    ).toBeInTheDocument();

    // "What the team agreed" section
    expect(screen.getByRole('heading', { name: 'What the team agreed' })).toBeInTheDocument();
    expect(screen.getByText('3 points')).toBeInTheDocument();
    expect(screen.getByText('Architecture agreed')).toBeInTheDocument();
    expect(screen.getByText('Database and infrastructure')).toBeInTheDocument();
    expect(screen.getByText('Frontend and team rules')).toBeInTheDocument();

    // "Still open" section
    expect(screen.getByRole('heading', { name: 'Still open' })).toBeInTheDocument();
    expect(screen.getByText(/Monitor Discord Gateway crawl rate limits/)).toBeInTheDocument();
    expect(screen.getByText(/Resolve duplicate BibTeX citation warnings/)).toBeInTheDocument();

    // Deadlines rail must NOT be rendered
    expect(screen.queryByText(/Deadlines from the chat/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your deadlines from the chat/i)).not.toBeInTheDocument();
  });

  it('displays (All) suffix when isAll scope is active', () => {
    const screenState = createMockScreen({ isAll: true });
    render(<SummaryCard screen={screenState} />);

    expect(screen.getByText('CS300_Project (All)')).toBeInTheDocument();
  });

  it('renders active summarization indicator and aria-busy when summarizing', () => {
    const screenState = createMockScreen({ isSummarizing: true });
    const { container } = render(<SummaryCard screen={screenState} />);

    expect(screen.getByText('Summarizing new messages…')).toBeInTheDocument();
    const panel = container.querySelector('.summary-card');
    expect(panel).toHaveAttribute('aria-busy', 'true');
  });

  it('renders new message count in sync indicator when new messages are available', () => {
    const screenState = createMockScreen({
      hasNew: true,
      summary: {
        ...SCENARIOS.new_gemini,
      },
    });
    render(<SummaryCard screen={screenState} />);

    expect(screen.getByText('14 new messages since the last summary')).toBeInTheDocument();
  });

  it('renders the Gemini quota warning, which the server sends as a throttled 429', () => {
    const screenState = createMockScreen({
      summary: { ...SCENARIOS.over_quota },
      failure: {
        kind: 'throttled',
        message: 'Gemini is over its quota, so the 14 new messages were not summarized.',
        retryAfterSeconds: 300,
      },
      retrySeconds: 300,
    });
    render(<SummaryCard screen={screenState} />);

    expect(screen.getByRole('status')).toHaveTextContent('Gemini is over its quota');
    expect(screen.getByRole('status')).toHaveTextContent('You can try again in 5m.');
    // The previous summary must survive the failure.
    expect(screen.getByText(/Sprint 1/)).toBeInTheDocument();
  });

  it('handles progressive disclosure expand/collapse when keyPoints exceeds 3', async () => {
    const extendedPoints = [
      { title: 'Point 1', detail: 'Detail 1' },
      { title: 'Point 2', detail: 'Detail 2' },
      { title: 'Point 3', detail: 'Detail 3' },
      { title: 'Point 4', detail: 'Detail 4' },
      { title: 'Point 5', detail: 'Detail 5' },
    ];
    const screenState = createMockScreen({
      summary: {
        ...SCENARIOS.up_to_date,
        keyPoints: extendedPoints,
      },
    });
    render(<SummaryCard screen={screenState} />);

    // Points 1-3 visible, 4-5 hidden
    expect(screen.getByText('Point 1')).toBeInTheDocument();
    expect(screen.getByText('Point 2')).toBeInTheDocument();
    expect(screen.getByText('Point 3')).toBeInTheDocument();
    expect(screen.queryByText('Point 4')).not.toBeInTheDocument();
    expect(screen.queryByText('Point 5')).not.toBeInTheDocument();

    // Expander button
    const expandBtn = screen.getByRole('button', { name: 'Show 2 more' });
    expect(expandBtn).toBeInTheDocument();

    // Click to expand
    await userEvent.click(expandBtn);
    expect(screen.getByText('Point 4')).toBeInTheDocument();
    expect(screen.getByText('Point 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument();

    // Click to collapse
    await userEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screen.queryByText('Point 4')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show 2 more' })).toBeInTheDocument();
  });

  it('does not render expander button when keyPoints length is 3 or less', () => {
    const screenState = createMockScreen();
    render(<SummaryCard screen={screenState} />);

    expect(screen.queryByRole('button', { name: /Show/i })).not.toBeInTheDocument();
  });

  it('renders a fallback message when keyPoints is empty', () => {
    const screenState = createMockScreen({
      summary: {
        ...SCENARIOS.up_to_date,
        keyPoints: [],
      },
    });
    render(<SummaryCard screen={screenState} />);

    expect(screen.getByText('No decisions recorded yet.')).toBeInTheDocument();
    expect(screen.getByText('0 points')).toBeInTheDocument();
  });

  it('omits the Still open section when unresolvedIssues is empty', () => {
    const screenState = createMockScreen({
      summary: {
        ...SCENARIOS.up_to_date,
        unresolvedIssues: [],
      },
    });
    render(<SummaryCard screen={screenState} />);

    expect(screen.queryByRole('heading', { name: 'Still open' })).not.toBeInTheDocument();
  });

  it('triggers selectScript when clicking scenario demo buttons in DEV mode', async () => {
    const screenState = createMockScreen();
    render(<SummaryCard screen={screenState} />);

    const newMessagesBtn = screen.getByRole('button', { name: '14 new messages' });
    await userEvent.click(newMessagesBtn);
    expect(screenState.selectScript).toHaveBeenCalledWith('new_gemini');
  });
});

describe('SummarizeButton', () => {
  it('returns null when project is null', () => {
    const screenState = createMockScreen({ project: null });
    const { container } = render(<SummarizeButton screen={screenState} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders Check for new messages when hasNew is false and handles click', async () => {
    const screenState = createMockScreen({ hasNew: false });
    render(<SummarizeButton screen={screenState} />);

    const btn = screen.getByRole('button', { name: 'Check for new messages' });
    expect(btn).toBeInTheDocument();
    await userEvent.click(btn);
    expect(screenState.summarize).toHaveBeenCalledTimes(1);
  });

  it('renders Summarize N new messages when hasNew is true', () => {
    const screenState = createMockScreen({
      hasNew: true,
      summary: {
        ...SCENARIOS.new_gemini,
      },
    });
    render(<SummarizeButton screen={screenState} />);

    expect(screen.getByRole('button', { name: 'Summarize 14 new messages' })).toBeInTheDocument();
  });

  it('is disabled when isSummarizing is true', () => {
    const screenState = createMockScreen({ isSummarizing: true });
    render(<SummarizeButton screen={screenState} />);

    const btn = screen.getByRole('button');
    expect(btn).toBeDisabled();
  });
});

describe('SummaryCard against the real backend', () => {
  const MARKDOWN =
    '## Overview\nSprint scope agreed.\n\n## Key Decisions\n- **Architecture:** adopt view 1\n\n## Open questions\n- Who owns deploys?';

  function liveScreen(overrides: Partial<SummaryScreen> = {}): SummaryScreen {
    const { headline, sections } = extractLede(parseSummaryMarkdown(MARKDOWN));
    return createMockScreen({
      isLive: true,
      sections,
      headline,
      latestTime: 'Nov 13, 12:30',
      model: 'configured-model-name',
      newMessagesCount: 0,
      hasNew: false,
      hasSummary: true,
      reason: 'cached',
      ...overrides,
    });
  }

  it('renders the model markdown through the existing sections', () => {
    render(<SummaryCard screen={liveScreen()} />);

    expect(screen.getByRole('heading', { name: 'Sprint scope agreed.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Key Decisions/ })).toBeInTheDocument();
    expect(screen.getByText('Architecture')).toBeInTheDocument();
    expect(screen.getByText('adopt view 1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Open questions/ })).toBeInTheDocument();
    expect(screen.getByText('Who owns deploys?')).toBeInTheDocument();
  });

  it('hides the demo scenario switcher', () => {
    render(<SummaryCard screen={liveScreen()} />);

    expect(screen.queryByRole('group', { name: 'Demo scenario' })).not.toBeInTheDocument();
  });

  it('prompts a retry but keeps the saved summary on screen when the generator fails', () => {
    render(
      <SummaryCard
        screen={liveScreen({
          failure: { kind: 'generator-failed', message: 'The AI provider could not produce a summary.' },
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('The AI provider could not produce a summary.');
    expect(screen.getByText(/last one that saved successfully/i)).toBeInTheDocument();
    // UC 2.5 alternative 2: the previous summary must still be readable.
    expect(screen.getByText('adopt view 1')).toBeInTheDocument();
  });

  it('counts down a throttled retry', () => {
    render(
      <SummaryCard
        screen={liveScreen({
          failure: { kind: 'throttled', message: 'Summaries are rate limited right now.', retryAfterSeconds: 90 },
          retrySeconds: 90,
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('You can try again in 1m 30s.');
  });

  it('says plainly when the server has no AI integration connected', () => {
    render(
      <SummaryCard
        screen={liveScreen({
          failure: { kind: 'not-connected', message: 'AI summarization is not connected on the server yet.' },
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('not connected on the server yet');
    expect(screen.getByText(/Reading the stored summary still works/i)).toBeInTheDocument();
  });

  it('explains an insufficient_messages outcome', () => {
    render(<SummaryCard screen={liveScreen({ reason: 'insufficient_messages', newMessagesCount: 3 })} />);

    expect(screen.getByRole('status')).toHaveTextContent('Not enough new messages yet.');
    expect(screen.getByRole('status')).toHaveTextContent('counted 3');
  });

  it('invites a first run when the project has no summary yet', () => {
    render(<SummaryCard screen={liveScreen({ sections: [], headline: '', hasSummary: false })} />);

    expect(screen.getByText(/No summary has been generated for this project yet/i)).toBeInTheDocument();
  });

  it('shows a loading state while the stored summary is read', () => {
    render(<SummaryCard screen={liveScreen({ isLoading: true })} />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading the saved summary…');
  });

  it('omits the timestamp before the first summary exists', () => {
    const { container } = render(<SummaryCard screen={liveScreen({ latestTime: '' })} />);

    expect(container.querySelector('.summary-meta-time')).toBeNull();
  });
});

describe('SummarizeButton against the real backend', () => {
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
