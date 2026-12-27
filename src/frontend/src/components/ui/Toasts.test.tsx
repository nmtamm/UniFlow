import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Toasts } from './Toasts';

describe('Toasts', () => {
  it('renders toast messages and invokes onDismiss when clicking the close button', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(
      <Toasts
        toasts={[
          { id: 10, message: 'Task moved to In Review', type: 'success', leaving: false },
          { id: 11, message: 'Saving…', type: 'info', leaving: true },
        ]}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText('Task moved to In Review')).toBeVisible();
    expect(screen.getByText('Saving…').closest('.toast')).toHaveClass('leaving');

    const closeButtons = screen.getAllByRole('button', { name: 'Dismiss notification' });
    expect(closeButtons).toHaveLength(2);
    await user.click(closeButtons[0]);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith(10);
  });

  it('omits the dismiss button when onDismiss is not provided', () => {
    render(
      <Toasts
        toasts={[{ id: 1, message: 'Read-only notice', type: 'warn', leaving: false }]}
      />,
    );

    expect(screen.getByText('Read-only notice')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Dismiss notification' })).not.toBeInTheDocument();
  });
});
