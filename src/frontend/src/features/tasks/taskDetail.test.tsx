import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

describe('task detail dialog', () => {
  it('opens when a card is clicked, but not when a card button is used', async () => {
    renderApp('/tasks', 'manager');
    const title = await screen.findByText('Configure CI/CD pipeline & bot token secrets');
    const card = title.closest('article')!;

    await userEvent.click(within(card).getByRole('button', { name: /Start task/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByText('Draft Tools Setup section for PA0'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Assignee')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Request rework' })).toBeInTheDocument();

    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
