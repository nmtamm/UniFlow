import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmptyState, Mascot } from '@/components/ui';

describe('Mascot', () => {
  it('renders transparent cutout by mascot name and applies size class', () => {
    const { container } = render(<Mascot name="tori" size="lg" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('data-mascot', 'tori');
    expect(img).toHaveAttribute('aria-hidden', 'true');
    expect(img).toHaveClass('ui-mascot', 'ui-mascot--lg');
    expect(img?.getAttribute('src')).toContain('turtle-cutout');
  });

  it('resolves legacy species IDs and exposes alt text when provided', () => {
    render(<Mascot name="monkey" size="sm" alt="Momo reading" />);
    const img = screen.getByRole('img', { name: 'Momo reading' });
    expect(img).toHaveAttribute('data-mascot', 'momo');
    expect(img).not.toHaveAttribute('aria-hidden');
    expect(img).toHaveClass('ui-mascot--sm');
  });
});

describe('EmptyState', () => {
  it('preserves plain rendering when mascot is omitted', () => {
    const { container } = render(<EmptyState title="No items">Try adding one.</EmptyState>);
    expect(screen.getByText('No items')).toBeInTheDocument();
    expect(screen.getByText('Try adding one.')).toBeInTheDocument();
    expect(container.querySelector('.empty-state--with-mascot')).toBeNull();
  });

  it('renders mascot, description, and action in pastel style', () => {
    const { container } = render(
      <EmptyState
        mascot="leo"
        size="lg"
        title="You're all caught up"
        description="New updates will appear here."
        action={<button type="button">Open board</button>}
      />,
    );
    expect(container.querySelector('.empty-state--with-mascot')).not.toBeNull();
    expect(container.querySelector('.empty-state--pastel')).not.toBeNull();
    expect(container.querySelector('img[data-mascot="leo"]')).toHaveClass('ui-mascot--lg');
    expect(screen.getByText("You're all caught up")).toBeInTheDocument();
    expect(screen.getByText('New updates will appear here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open board' })).toBeInTheDocument();
  });
});
