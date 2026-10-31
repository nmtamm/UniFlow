import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

describe('role-based views', () => {
  it('redirects signed-out visitors to the login screen', async () => {
    renderApp('/tasks');
    expect(
      await screen.findByRole('heading', { name: 'Welcome back to UniFlow' }),
    ).toBeInTheDocument();
  });

  it('signs in as the demo manager and shows manager-only tools', async () => {
    renderApp('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Manager view · All team tasks')).toBeInTheDocument();
    expect(screen.getByText('Data & AI (Manager)')).toBeInTheDocument();
  });

  it('shows a member only their own tasks on the board, under their own name', async () => {
    renderApp('/tasks', 'member');
    expect(await screen.findByText("Member view · Tuan Anh's tasks only")).toBeInTheDocument();
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeInTheDocument();
    expect(
      screen.queryByText('LLM evaluation: Qwen2.5-7B on local inference'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Auto-order into sprint/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Data & AI (Manager)')).not.toBeInTheDocument();
  });

  it('uses the signed-in member’s name, not the demo persona', async () => {
    const { db } = await import('@/services/mock');
    const phat = db.members.find((m) => m.id === 'u_phat')!;
    renderApp('/extraction', { role: 'member', member: phat });
    expect(
      await screen.findByText('My extracted tasks (Hung Phat)'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Write User Interview section in PA0 report'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Review interactive prototype HTML draft')).not.toBeInTheDocument();
  });

  it('allows a non-manager member to view and activate AI Conversation Summary on extraction screen', async () => {
    renderApp('/extraction', 'member');
    const summaryBtn = await screen.findByRole('button', { name: /AI Conversation Summary/i });
    expect(summaryBtn).toBeInTheDocument();

    await userEvent.click(summaryBtn);
    expect(
      await screen.findByText(/Conversation is up to date/i),
    ).toBeInTheDocument();
  });

  it('lets a manager request rework, which creates a linked task', async () => {
    renderApp('/tasks', 'manager');
    const reviewColumn = await screen.findByRole('region', { name: 'In review column' });
    const card = within(reviewColumn)
      .getByText('Draft Tools Setup section for PA0')
      .closest('article')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Request rework' }));
    expect(
      await screen.findByText('[Rework] Revise & fix: Draft Tools Setup section for PA0'),
    ).toBeInTheDocument();
    expect(within(card).getByText('Waiting on TASK-105-R1')).toBeInTheDocument();
  });

  it('renders Tam as a manager in CS300_Project and as a member in AI_Research_Lab', async () => {
    renderApp('/tasks', 'manager');
    expect(await screen.findByText('Manager view · Full project board')).toBeInTheDocument();
    expect(await screen.findByText('Manager · CS300_Project')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Auto-order into sprint/ })).toBeInTheDocument();
    expect(screen.getByText('Data & AI (Manager)')).toBeInTheDocument();

    // Switch project scope to AI_Research_Lab
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);

    // Tam's view in AI_Research_Lab must be non-manager (member)
    expect(await screen.findByText("Member view · Minh Tam's tasks only")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Auto-order into sprint/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Data & AI (Manager)')).not.toBeInTheDocument();
    expect(screen.getByText('Member · AI_Research_Lab')).toBeInTheDocument();

    // Board displays only Tam's task, not Tuan Anh's task
    expect(
      await screen.findByText('Curate Vietnamese dialogue dataset for fine-tuning'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Evaluate LoRA rank hyperparameters on Qwen2.5'),
    ).not.toBeInTheDocument();

    // Filter dropdown is disabled and locked to Minh Tam (you)
    const filterSelect = screen.getByLabelText('Filter by member');
    expect(filterSelect).toBeDisabled();
    expect(within(filterSelect).getByText('Minh Tam (you)')).toBeInTheDocument();
  });
});
