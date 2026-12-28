import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AiReviewGuardrail } from './AiReviewGuardrail';

describe('AiReviewGuardrail', () => {
  it('renders an assertive alert with the backend rejection reason and guidance', () => {
    const onDismiss = vi.fn();
    const onUseTaskEvidence = vi.fn();

    render(
      <AiReviewGuardrail
        message="The provided draft is not genuine workplace performance feedback."
        onUseTaskEvidence={onUseTaskEvidence}
        onDismiss={onDismiss}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
    expect(screen.getByText('Performance review content only')).toBeInTheDocument();
    expect(
      screen.getByText('The provided draft is not genuine workplace performance feedback.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use task evidence' }));
    expect(onUseTaskEvidence).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('disables Use task evidence while an AI request is busy', () => {
    render(
      <AiReviewGuardrail
        message="Draft rejected."
        busy
        onUseTaskEvidence={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Use task evidence' })).toBeDisabled();
  });
});
