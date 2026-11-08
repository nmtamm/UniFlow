import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Project } from '@/types';
import { SummarizeButton, SummaryCard } from './SummaryCard';
import { SCENARIOS } from './summaryScenarios';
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

function createMockScreen(overrides: Partial<SummaryScreen> = {}): SummaryScreen {
  return {
    project: mockProject,
    isAll: false,
    activeScript: 'up_to_date',
    summary: { ...SCENARIOS.up_to_date },
    hasNew: false,
    isSummarizing: false,
    quotaExceeded: false,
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

  it('renders the Gemini quota warning when quota is exceeded', () => {
    const screenState = createMockScreen({
      quotaExceeded: true,
      summary: {
        ...SCENARIOS.over_quota,
      },
    });
    render(<SummaryCard screen={screenState} />);

    expect(screen.getByText('Gemini is over its quota.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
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
