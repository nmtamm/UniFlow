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
    expect(screen.getByText('Data Retrieval')).toBeInTheDocument();
  });

  it('shows a member only their own tasks on the board, under their own name', async () => {
    renderApp('/tasks', 'member');
    expect(await screen.findByRole('heading', { name: 'Task board' })).toBeInTheDocument();
    expect(screen.queryByText(/Member view/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Workflow board/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'My task feedback' })).not.toBeInTheDocument();
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeInTheDocument();
    expect(
      screen.queryByText('LLM evaluation: Qwen2.5-7B on local inference'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Auto-order into sprint/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Data & AI (Manager)')).not.toBeInTheDocument();
    expect(screen.getByText('Tuan Anh (you)')).toBeInTheDocument();
  });

  it('uses the signed-in member’s name, not the demo persona', async () => {
    const { db } = await import('@/services/mock');
    const phat = db.members.find((m) => m.id === 'u_phat')!;
    renderApp('/extraction', { role: 'member', member: phat });
    expect(await screen.findByText('My extracted tasks (Hung Phat)')).toBeInTheDocument();
    expect(
      await screen.findByText('Write User Interview section in PA0 report'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Review interactive prototype HTML draft')).not.toBeInTheDocument();
  });

  it('removes AI Conversation Summary from extraction screen and provides it on the AI summary screen', async () => {
    renderApp('/extraction', 'member');
    // AI Conversation Summary card removed from Task extraction screen
    expect(
      screen.queryByRole('button', { name: /AI Conversation Summary/i }),
    ).not.toBeInTheDocument();

    // Left panel does NOT have "Fetch messages"
    expect(screen.queryByRole('button', { name: /Fetch messages/i })).not.toBeInTheDocument();

    // Left panel has "AI summary" tab
    const aiSummaryTab = screen.getByRole('link', { name: /AI summary/i });
    expect(aiSummaryTab).toBeInTheDocument();

    // Navigate to new AI summary screen
    await userEvent.click(aiSummaryTab);

    // AI Conversation Summary is present on the new screen and a non-manager can re-check it
    expect(
      await screen.findByRole('heading', { name: /AI Conversation Summary/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Your deadlines from the chat' }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Check for new messages' }));
    expect(await screen.findByText(/Conversation is up to date/i)).toBeInTheDocument();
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
    expect(await screen.findByRole('heading', { name: 'Task board' })).toBeInTheDocument();
    expect(screen.queryByText(/Manager view/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'AI auto-assign' })).not.toBeInTheDocument();
    expect(await screen.findByText('Manager · CS300_Project')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Auto-order into sprint/ })).toBeInTheDocument();
    expect(screen.getByText('Data Retrieval')).toBeInTheDocument();

    // Switch project scope to AI_Research_Lab
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);

    // Tam's view in AI_Research_Lab must be non-manager (member)
    expect(screen.queryByText(/Member view/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Auto-order into sprint/ }),
    ).not.toBeInTheDocument();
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

  it('demonstrates Use Case 2.6: Scenario 6 demos, choosing view, and bottom refresh button disable state', async () => {
    renderApp('/extraction', 'manager');

    // 1. Scenario 6 Demos rendered outside above the card; artificial perspective switcher row deleted
    expect(await screen.findByText('Scenario 6 Demos:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Flow A: 3 Valid Candidates/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alt 1: Ambiguity Flags/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alt 2: Zero Tasks/i })).toBeInTheDocument();
    expect(screen.queryByText('Perspective view:')).not.toBeInTheDocument();

    // Activation button "Extract new tasks" is rendered in CS300_Project manager view
    expect(screen.getByRole('button', { name: /Extract new tasks/i })).toBeInTheDocument();
    // Redundant pending/confirmed counter is deleted
    expect(screen.queryByText(/\d+ pending · \d+ confirmed/i)).not.toBeInTheDocument();

    // 2. In Flow A, tasks exist and Refresh button is enabled
    expect(
      await screen.findByText('Write User Interview section in PA0 report'),
    ).toBeInTheDocument();
    const refreshBtn = screen.getByRole('button', { name: /^Refresh$/i });
    expect(refreshBtn).toBeInTheDocument();
    expect(refreshBtn).not.toBeDisabled();

    // Verify Manager view: NO checkbox on the left, but individual Confirm button near Discard
    expect(screen.queryByTitle('Confirm task to project board')).not.toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', {
      name: 'Confirm Review interactive prototype HTML draft',
    });
    expect(confirmBtn).toBeInTheDocument();

    // Confirm the task -> it freezes awaiting assignee feedback
    await userEvent.click(confirmBtn);
    expect(
      (await screen.findAllByText('⏳ Frozen · Awaiting assignee feedback')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByRole('button', { name: 'Frozen Review interactive prototype HTML draft' }),
    ).toBeDisabled();

    // 3. Switch to Alt 2 (Zero Tasks)
    const alt2Btn = screen.getByRole('button', { name: /Alt 2: Zero Tasks/i });
    await userEvent.click(alt2Btn);

    expect(
      await screen.findByText('No actionable tasks detected in message stream since checkpoint.'),
    ).toBeInTheDocument();
    // Refresh button at bottom of card is disabled when tasks.length === 0
    expect(refreshBtn).toBeDisabled();

    // 4. Switch to Alt 1 (Ambiguity Flags)
    const alt1Btn = screen.getByRole('button', { name: /Alt 1: Ambiguity Flags/i });
    await userEvent.click(alt1Btn);

    expect(await screen.findByText(/LLM flagged ambiguous metadata/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Ambiguous Assignee/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Missing Deadline/i).length).toBeGreaterThan(0);
    expect(refreshBtn).not.toBeDisabled();

    // 5. Switch project scope to AI_Research_Lab -> Tam sees Non-manager's view for Tam
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);

    expect(await screen.findByText('My extracted tasks (Minh Tam)')).toBeInTheDocument();
    expect(
      await screen.findByText('Curate Vietnamese dialogue dataset for fine-tuning'),
    ).toBeInTheDocument();
  });
});
