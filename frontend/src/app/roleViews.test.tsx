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
    await userEvent.click(await screen.findByRole('button', { name: 'Manager (Minh Tam)' }));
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
      await screen.findByText('Member view · Assigned to you (Hung Phat)'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Write User Interview section in PA0 report'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Review interactive prototype HTML draft')).not.toBeInTheDocument();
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
});
