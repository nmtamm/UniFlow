import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SummaryCheckpointItem } from '@/types';
import { CheckpointCarousel } from './CheckpointCarousel';

const CHECKPOINTS: SummaryCheckpointItem[] = [
  {
    id: 101,
    projectId: 1,
    checkpoint: '2026-10-20T07:30:00Z',
    summary: '# Sprint 1\n**Architecture:** Initial database schema agreed by the team with full audit logging and backup policies for production.',
    isLatest: false,
  },
  {
    id: 102,
    projectId: 1,
    checkpoint: '2026-10-21T14:45:00Z',
    summary: '## Sprint 2\nBackend deployment completed successfully.',
    isLatest: true,
  },
];

describe('CheckpointCarousel', () => {
  it('renders checkpoint cards, count badge, stripped preview snippet, and Viewing label', () => {
    render(
      <CheckpointCarousel
        checkpoints={CHECKPOINTS}
        selectedId={102}
        onSelectCheckpoint={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('region', { name: 'Historical checkpoints' })).toBeInTheDocument();
    expect(screen.getByText('2 checkpoints')).toBeInTheDocument();

    const firstCard = screen.getByRole('button', { name: 'Checkpoint #1' });
    expect(within(firstCard).getByText('#1')).toBeInTheDocument();
    expect(within(firstCard).getByText(/Architecture: Initial database schema/)).toBeInTheDocument();
    expect(within(firstCard).getByText(/…$/)).toBeInTheDocument();
    expect(within(firstCard).queryByText('Viewing')).not.toBeInTheDocument();

    const secondCard = screen.getByRole('button', { name: 'Checkpoint #2' });
    expect(within(secondCard).getByText('Latest')).toBeInTheDocument();
    expect(within(secondCard).getByText('Viewing')).toBeInTheDocument();
  });

  it('filters checkpoints by keyword and clears the search query', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [query, setQuery] = useState('');
      return (
        <CheckpointCarousel
          checkpoints={CHECKPOINTS}
          selectedId={102}
          onSelectCheckpoint={vi.fn()}
          searchQuery={query}
          onSearchChange={setQuery}
        />
      );
    }

    render(<Harness />);
    const input = screen.getByPlaceholderText('Search checkpoints by keyword or date...');
    await user.type(input, 'database');

    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checkpoint #1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Checkpoint #2' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('2 checkpoints')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checkpoint #2' })).toBeInTheDocument();
  });

  it('filters checkpoints by formatted date string and shows empty state when unmatched', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [query, setQuery] = useState('');
      return (
        <CheckpointCarousel
          checkpoints={CHECKPOINTS}
          selectedId={102}
          onSelectCheckpoint={vi.fn()}
          searchQuery={query}
          onSearchChange={setQuery}
        />
      );
    }

    render(<Harness />);
    const input = screen.getByPlaceholderText('Search checkpoints by keyword or date...');
    await user.type(input, 'Oct 20');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'nonexistent-keyword');
    expect(screen.getByText('No matching checkpoints found for "nonexistent-keyword".')).toBeInTheDocument();
  });

  it('selects checkpoint on click and on Enter or Space key', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <CheckpointCarousel
        checkpoints={CHECKPOINTS}
        selectedId={102}
        onSelectCheckpoint={onSelect}
        searchQuery=""
        onSearchChange={vi.fn()}
      />,
    );

    const firstCard = screen.getByRole('button', { name: 'Checkpoint #1' });
    await user.click(firstCard);
    expect(onSelect).toHaveBeenNthCalledWith(1, CHECKPOINTS[0]);

    firstCard.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it('shows loading state when checkpoints list is empty and isLoading is true', () => {
    render(
      <CheckpointCarousel
        checkpoints={[]}
        selectedId={null}
        onSelectCheckpoint={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
        isLoading
      />,
    );

    expect(screen.getByText('Loading checkpoints...')).toBeInTheDocument();
  });

  it('preserves Latest badge on the latest checkpoint when search filters the list', () => {
    /** Known Defect #7: CheckpointCarousel.tsx checks `idx === checkpoints.length - 1` on filtered index. */
    render(
      <CheckpointCarousel
        checkpoints={CHECKPOINTS}
        selectedId={102}
        onSelectCheckpoint={vi.fn()}
        searchQuery="deployment"
        onSearchChange={vi.fn()}
      />,
    );

    const card = screen.getByRole('button', { name: 'Checkpoint #1' });
    expect(within(card).getByText('Latest')).toBeInTheDocument();
  });
});
