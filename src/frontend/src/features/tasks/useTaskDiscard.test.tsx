import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useTaskDiscard } from './useTaskDiscard';

function DiscardHarness({
  dirty,
  busy = false,
  onClose,
}: {
  dirty: boolean;
  busy?: boolean;
  onClose: () => void;
}) {
  const { close, discardPrompt } = useTaskDiscard(dirty, busy, onClose);
  return (
    <div>
      <button type="button" onClick={close}>
        Close modal
      </button>
      {discardPrompt}
    </div>
  );
}

describe('useTaskDiscard', () => {
  it('closes immediately when form is not dirty', () => {
    const onClose = vi.fn();
    render(<DiscardHarness dirty={false} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Discard your changes?')).not.toBeInTheDocument();
  });

  it('ignores close requests while busy', () => {
    const onClose = vi.fn();
    render(<DiscardHarness dirty busy onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Discard your changes?')).not.toBeInTheDocument();
  });

  it('prompts when dirty and supports Keep editing and Discard actions', () => {
    const onClose = vi.fn();
    render(<DiscardHarness dirty onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Discard your changes?' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Discard your changes?')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
