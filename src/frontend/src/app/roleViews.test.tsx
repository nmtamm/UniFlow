import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';
import { renderApp } from '@/test/renderApp';
import type { Role } from '@/types';

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

function renderSummaryWorkspace(path: string, role: Role) {
  vi.spyOn(api.projects, 'listProjects').mockResolvedValue([
    {
      id: 1,
      name: 'CS300 Project',
      shortName: 'CS300',
      platform: 'Discord',
      channel: '#general',
      description: '',
      purposes: [],
      tone: 'klein',
    },
    {
      id: 2,
      name: 'Research Lab',
      shortName: 'LAB',
      platform: 'Telegram',
      channel: '',
      description: '',
      purposes: [],
      tone: 'purple',
    },
  ]);
  vi.spyOn(api.projects, 'getProjectRole').mockResolvedValue(role);
  const readSettings = vi.spyOn(api.summary, 'getSummarySettings').mockImplementation(async (projectId) => ({
    projectId,
    autoSummaryEnabled: false,
    minTimeMinutes: 30,
    minMessages: projectId === 1 ? 7 : 12,
  }));
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  const readSummary = vi.spyOn(api.summary, 'getProjectSummary').mockResolvedValue({
    projectId: 1,
    markdown: '# What the team agreed\n\nStart with the task board.',
    isNew: false,
    latestSummarizationTime: '2026-10-21T07:30:00Z',
    newMessagesCount: 0,
    model: null,
    tokensUsed: 0,
    reason: 'up_to_date',
  });
  renderApp(path, {
    role,
    member: { id: 7, name: 'Minh Tam', fullName: 'Minh Tam', initials: 'MT', avatarColor: '#4361ee' },
  });
  return { readSettings, readSummary };
}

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
      screen.queryByRole('button', { name: /Organize tasks/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Data & AI (Manager)')).not.toBeInTheDocument();
    expect(screen.getByText('Tuan Anh (you)')).toBeInTheDocument();
  });

  it('keeps Task extraction for managers only', async () => {
    const { db } = await import('@/services/mock');
    const phat = db.members.find((m) => m.id === 'u_phat')!;
    renderApp('/extraction', { role: 'member', member: phat });
    // A member who opens the address directly lands on the dashboard
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Task extraction/i })).not.toBeInTheDocument();
  });

  it('provides the AI summary screen to members', async () => {
    renderSummaryWorkspace('/dashboard', 'member');
    const trigger = vi.spyOn(api.summary, 'triggerSummarize').mockResolvedValue({
      projectId: 1,
      status: 'processing',
    });
    vi.spyOn(api.summary, 'getSummaryStatus').mockResolvedValue({
      projectId: 1,
      status: 'completed',
      reason: 'up_to_date',
      latestCheckpointId: null,
      message: 'Conversation is up to date.',
      updatedAt: null,
    });

    // Left panel does NOT have "Fetch messages"
    expect(screen.queryByRole('button', { name: /Fetch messages/i })).not.toBeInTheDocument();

    // Left panel has "AI summary" tab
    const aiSummaryTab = screen.getByRole('link', { name: /AI summary/i });
    expect(aiSummaryTab).toBeInTheDocument();

    // Navigate to new AI summary screen
    await userEvent.click(aiSummaryTab);

    // The summary is on the new screen and a non-manager can check for new messages
    expect(
      await screen.findByRole('heading', { name: 'What the team agreed' }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Check for new messages' }));
    expect(await screen.findByText(/Conversation is up to date/i)).toBeInTheDocument();
    expect(trigger).toHaveBeenCalledWith(1);
  });

  it('renders Tam as a manager in CS300_Project and as a member in AI_Research_Lab', async () => {
    renderApp('/tasks', 'manager');
    expect(await screen.findByRole('heading', { name: 'Task board' })).toBeInTheDocument();
    expect(screen.queryByText(/Manager view/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'AI auto-assign' })).not.toBeInTheDocument();
    expect(await screen.findByText('Manager · CS300_Project')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Organize tasks/ })).toBeInTheDocument();
    expect(screen.getByText('Data Retrieval')).toBeInTheDocument();

    // Switch project scope to AI_Research_Lab
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);

    // Tam's view in AI_Research_Lab must be non-manager (member)
    expect(screen.queryByText(/Member view/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Organize tasks/ }),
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

    // 5. Switch project scope to AI_Research_Lab
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);

    // Tam is only a member there, so Task extraction disappears
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Task extraction/i })).not.toBeInTheDocument();
  });

  it('lets a manager edit summary settings in the side panel without leaving the current page', async () => {
    const { readSummary } = renderSummaryWorkspace('/tasks', 'manager');
    const save = vi.spyOn(api.summary, 'updateSummarySettings').mockResolvedValue({
      projectId: 1,
      autoSummaryEnabled: false,
      minTimeMinutes: 30,
      minMessages: 20,
    });

    const sidebar = screen.getByRole('navigation');
    await userEvent.click(await within(sidebar).findByRole('button', { name: 'Summary settings' }));
    const minMessages = await screen.findByLabelText('Minimum new messages');
    expect(minMessages).toHaveValue(7);
    await userEvent.clear(minMessages);
    await userEvent.type(minMessages, '20');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Summary settings saved.')).toBeInTheDocument();
    expect(save).toHaveBeenCalledWith(1, expect.objectContaining({ minMessages: 20 }));
    expect(screen.getByRole('heading', { name: 'Task board' })).toBeInTheDocument();
    expect(readSummary).not.toHaveBeenCalled();

    await userEvent.click(within(sidebar).getByRole('link', { name: 'AI summary' }));
    const summaryPage = screen.getByRole('main');
    expect(await within(summaryPage).findByRole('heading', { name: 'What the team agreed' })).toBeVisible();
    expect(within(summaryPage).getByRole('button', { name: 'Check for new messages' })).toBeVisible();
    expect(within(summaryPage).queryByRole('button', { name: 'Summary settings' })).toBeNull();
  });

  it('retries a settings read and keeps valid edits when a save fails', async () => {
    const { readSettings } = renderSummaryWorkspace('/tasks', 'manager');
    let rejectRead!: (error: Error) => void;
    readSettings.mockImplementationOnce(
      () => new Promise((_, reject) => { rejectRead = reject; }),
    );
    const save = vi.spyOn(api.summary, 'updateSummarySettings')
      .mockRejectedValueOnce(new Error('Connection interrupted'))
      .mockResolvedValueOnce({ projectId: 1, autoSummaryEnabled: false, minTimeMinutes: 30, minMessages: 1 });
    const user = userEvent.setup();

    const openSettings = await screen.findByRole('button', { name: 'Summary settings' });
    act(() => onlineManager.setOnline(false));
    await user.click(openSettings);
    const dialog = screen.getByRole('dialog', { name: 'Summary settings' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Loading summary settings');
    rejectRead(new Error('Network unavailable'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not load summary settings');
    expect(within(dialog).queryByRole('button', { name: 'Save settings' })).toBeNull();
    act(() => onlineManager.setOnline(true));
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));

    const interval = await screen.findByLabelText('Minimum time between summaries');
    const messages = screen.getByLabelText('Minimum new messages');
    const submit = screen.getByRole('button', { name: 'Save settings' });
    await user.clear(interval);
    await user.type(interval, '29');
    expect(submit).toBeDisabled();
    await user.clear(interval);
    await user.type(interval, '30');
    await user.clear(messages);
    await user.type(messages, '0');
    expect(submit).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
    await user.clear(messages);
    await user.type(messages, '1');
    act(() => onlineManager.setOnline(false));
    await user.click(submit);
    const formDialog = screen.getByRole('dialog', { name: 'Summary settings' });
    expect(await within(formDialog).findByRole('alert')).toHaveTextContent(
      'Could not save summary settings',
    );
    expect(interval).toHaveValue(30);
    expect(messages).toHaveValue(1);
    act(() => onlineManager.setOnline(true));
    await user.click(submit);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Summary settings' })).toBeNull());
    expect(save).toHaveBeenLastCalledWith(1, {
      autoSummaryEnabled: false,
      minTimeMinutes: 30,
      minMessages: 1,
    });
  });

  it('loads settings for the newly selected project', async () => {
    renderSummaryWorkspace('/tasks', 'manager');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Summary settings' }));
    expect(await screen.findByLabelText('Minimum new messages')).toHaveValue(7);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByTitle('Switch project or add one from Discord / Telegram'));
    await user.click(await screen.findByRole('menuitemradio', { name: /Research Lab/ }));
    await user.click(await screen.findByRole('button', { name: 'Summary settings' }));
    expect(await screen.findByLabelText('Minimum new messages')).toHaveValue(12);
  });

  it('does not show summary settings to members', async () => {
    renderSummaryWorkspace('/summary', 'member');
    await screen.findByRole('heading', { name: 'What the team agreed' });
    expect(screen.queryByRole('button', { name: 'Summary settings' })).not.toBeInTheDocument();
  });
});
