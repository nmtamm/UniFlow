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

    // The summary is on the new screen and a non-manager can check for new messages
    expect(
      await screen.findByRole('heading', { name: 'Your deadlines from the chat' }),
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

  it('demonstrates Use Case 2.6: Scenario 6 demos, one-by-one confirmation and missing details', async () => {
    renderApp('/extraction', 'manager');

    // 1. Scenario 6 demos sit below the list; "Extract new tasks" is in the top bar
    expect(await screen.findByRole('group', { name: 'Demo scenario' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3 clear tasks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Missing details' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No tasks found' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Extract new tasks/i })).toBeInTheDocument();
    // Tasks are confirmed one by one; there is no bulk "Confirm all"
    expect(screen.queryByRole('button', { name: /Confirm all/i })).not.toBeInTheDocument();

    // 2. Flow A: tasks are listed for review
    expect(
      await screen.findByText('Write User Interview section in PA0 report'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Needs your review' })).toBeInTheDocument();

    // Confirming a task moves it to "Waiting for the assignee"
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirm Review interactive prototype HTML draft' }),
    );
    expect(
      (await screen.findAllByText(/Waiting for Tuan Anh to accept/)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.queryByRole('button', { name: 'Confirm Review interactive prototype HTML draft' }),
    ).not.toBeInTheDocument();

    // 3. Switch to "No tasks found"
    await userEvent.click(screen.getByRole('button', { name: 'No tasks found' }));
    expect(
      await screen.findByText('No tasks were found in the messages since the last extraction.'),
    ).toBeInTheDocument();

    // 4. Switch to "Missing details"
    await userEvent.click(screen.getByRole('button', { name: 'Missing details' }));
    expect((await screen.findAllByText('No assignee in the chat')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('No deadline in the chat').length).toBeGreaterThan(0);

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

  it('lets a manager set the summary cooldown', async () => {
    renderApp('/summary', 'manager');
    await userEvent.click(await screen.findByRole('button', { name: 'Summary settings' }));

    const minMessages = await screen.findByLabelText('Minimum new messages');
    await userEvent.clear(minMessages);
    await userEvent.type(minMessages, '20');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Summary settings saved.')).toBeInTheDocument();

    // 14 new messages is below the new minimum of 20, so nothing is summarized
    await userEvent.click(screen.getByRole('button', { name: '14 new messages' }));
    await userEvent.click(screen.getByRole('button', { name: 'Summarize 14 new messages' }));
    expect(
      await screen.findByText('Only 14 new messages so far. A summary needs at least 20.'),
    ).toBeInTheDocument();
  });

  it('does not show summary settings to members', async () => {
    renderApp('/summary', 'member');
    await screen.findByRole('heading', { name: 'Your deadlines from the chat' });
    expect(screen.queryByRole('button', { name: 'Summary settings' })).not.toBeInTheDocument();
  });
});
