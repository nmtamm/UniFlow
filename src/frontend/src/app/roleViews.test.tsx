import axios from 'axios';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';
import { readNavCache, useProjectScopeStore } from '@/stores/projectScopeStore';
import { renderApp } from '@/test/renderApp';
import type { AppNotification, InboxEntry, Member, Project, Role, Task } from '@/types';

const PROJECTS: Project[] = [
  {
    id: 1,
    name: 'CS300_Project',
    shortName: 'CS300',
    platform: 'Discord',
    channel: '#general',
    description: '',
    purposes: [],
    tone: 'klein',
  },
  {
    id: 2,
    name: 'AI_Research_Lab',
    shortName: 'AILab',
    platform: 'Telegram',
    channel: '',
    description: '',
    purposes: [],
    tone: 'purple',
  },
];

const MEMBERS: Member[] = [
  {
    id: 7,
    name: 'Minh Tam',
    fullName: 'Minh Tam',
    initials: 'MT',
    avatarColor: '#4361ee',
  },
  {
    id: 8,
    name: 'Tuan Anh',
    fullName: 'Tuan Anh',
    initials: 'TA',
    avatarColor: '#059669',
  },
];

const TASKS_BY_PROJECT: Record<number, Task[]> = {
  1: [
    {
      id: 101,
      title: 'Review interactive prototype HTML draft',
      description: '',
      projectId: 1,
      assigneeId: 8,
      assignedDate: '2026-10-01',
      status: 'to-do',
      dueDate: '2026-10-25',
      purpose: 'Data Retrieval',
      sprint: null,
      isPersonal: false,
      parentId: null,
      childId: null,
      resources: [],
      review: null,
      sprint_id: null,
      purpose_id: 1,
    },
    {
      id: 102,
      title: 'LLM evaluation: Qwen2.5-7B on local inference',
      description: '',
      projectId: 1,
      assigneeId: 7,
      assignedDate: '2026-10-01',
      status: 'on-going',
      dueDate: '2026-10-26',
      purpose: 'Data Retrieval',
      sprint: null,
      isPersonal: false,
      parentId: null,
      childId: null,
      resources: [],
      review: null,
      sprint_id: null,
      purpose_id: 1,
    },
  ],
  2: [
    {
      id: 201,
      title: 'Curate Vietnamese dialogue dataset for fine-tuning',
      description: '',
      projectId: 2,
      assigneeId: 7,
      assignedDate: '2026-10-01',
      status: 'to-do',
      dueDate: '2026-10-27',
      purpose: null,
      sprint: null,
      isPersonal: false,
      parentId: null,
      childId: null,
      resources: [],
      review: null,
      sprint_id: null,
      purpose_id: null,
    },
    {
      id: 202,
      title: 'Evaluate LoRA rank hyperparameters on Qwen2.5',
      description: '',
      projectId: 2,
      assigneeId: 8,
      assignedDate: '2026-10-01',
      status: 'to-do',
      dueDate: '2026-10-28',
      purpose: null,
      sprint: null,
      isPersonal: false,
      parentId: null,
      childId: null,
      resources: [],
      review: null,
      sprint_id: null,
      purpose_id: null,
    },
  ],
};

function mockWorkspaceApis(rolesByProject: Record<number, Role>) {
  vi.spyOn(api.projects, 'listProjects').mockResolvedValue(PROJECTS);
  vi.spyOn(api.projects, 'getProjectRole').mockImplementation(async (_userId, projectId) => ({
    role: rolesByProject[projectId] ?? 'member',
  }));
  vi.spyOn(api.projects, 'listMembers').mockResolvedValue(MEMBERS);
  vi.spyOn(api.tasks, 'listTasks').mockImplementation(
    async (_userId, projectId) => TASKS_BY_PROJECT[projectId] ?? [],
  );
  vi.spyOn(api.tasks, 'listSprints').mockResolvedValue([]);
  vi.spyOn(api.tasks, 'listPurposes').mockResolvedValue([
    { id: 1, project_id: 1, description: 'Data Retrieval' },
  ]);
  vi.spyOn(api.inbox, 'listInbox').mockResolvedValue([]);
  vi.spyOn(api.notifications, 'listNotifications').mockResolvedValue([]);
  vi.spyOn(api.extraction, 'listExtractedTasks').mockResolvedValue([]);
  vi.spyOn(api.reminders, 'listPendingCheckIns').mockResolvedValue([]);
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});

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
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([
    {
      projectId: 1,
      id: 1,
      summary: '# What the team agreed\n\nStart with the task board.',
      checkpoint: '2026-10-21T07:30:00Z',
      isLatest: true,
    },
  ]);
  renderApp(path, {
    role,
    member: {
      id: 7,
      name: 'Minh Tam',
      fullName: 'Minh Tam',
      initials: 'MT',
      avatarColor: '#4361ee',
    },
  });
}

describe('role-based views', () => {
  it('redirects signed-out visitors to the login screen', async () => {
    renderApp('/tasks');
    expect(
      await screen.findByRole('heading', { name: 'Welcome back to UniFlow' }),
    ).toBeInTheDocument();
  });

  it('signs in as the demo manager and shows manager-only tools', async () => {
    mockWorkspaceApis({ 1: 'manager', 2: 'member' });
    vi.spyOn(api.auth, 'login').mockResolvedValue({
      role: 'manager',
      member: MEMBERS[0],
      token: 'demo-token',
    });
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText('Username'), 'manager_dev');
    await userEvent.type(screen.getByLabelText('Password'), 'valid-password');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Task extraction/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Project settings/i })).toBeInTheDocument();
  });

  it('shows a member only their own tasks on the board, under their own name', async () => {
    mockWorkspaceApis({ 1: 'member', 2: 'member' });
    renderApp('/tasks', { role: 'member', member: MEMBERS[1] });
    expect(await screen.findByRole('heading', { name: 'Task board' })).toBeInTheDocument();
    expect(screen.queryByText(/Member view/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Workflow board/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'My task feedback' })).not.toBeInTheDocument();
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeInTheDocument();
    expect(
      screen.queryByText('LLM evaluation: Qwen2.5-7B on local inference'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Organize tasks/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Data & AI (Manager)')).not.toBeInTheDocument();
    expect(screen.getByText('Tuan Anh (you)')).toBeInTheDocument();
  });

  it('keeps Task extraction for managers only', async () => {
    const { db } = await import('@/test/fixtures/mock');
    const phat = db.members.find((m) => m.id === 9)!;
    renderApp('/extraction', { role: 'member', member: phat });
    // A member who opens the address directly lands on the dashboard
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Task extraction/i })).not.toBeInTheDocument();
  });

  it('provides the AI summary screen to members', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });
    renderSummaryWorkspace('/dashboard', 'member');
    const trigger = vi.spyOn(api.summary, 'triggerSummarize').mockResolvedValue({
      projectId: 1,
      status: 'processing',
      message: 'Summary queued.',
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

    await userEvent.click(await screen.findByRole('button', { name: 'Summarize' }));
    expect(await screen.findByText(/Summary queued/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Summarizing…' })).toBeDisabled();
    expect(screen.getByText('Summarizing new messages…')).toBeInTheDocument();
    expect(trigger).toHaveBeenCalledWith(7, 1);
  });

  it('renders Tam as a manager in CS300_Project and as a member in AI_Research_Lab', async () => {
    mockWorkspaceApis({ 1: 'manager', 2: 'member' });
    renderApp('/tasks', { role: 'manager', member: MEMBERS[0] });
    expect(await screen.findByRole('heading', { name: 'Task board' })).toBeInTheDocument();
    expect(screen.queryByText(/Manager view/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'AI auto-assign' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Organize tasks/ })).toBeInTheDocument();
    const sidebar = () => within(screen.getByTitle('Account settings'));
    expect(sidebar().getByText('Manager')).toBeInTheDocument();
    expect(sidebar().queryByText('CS300_Project')).not.toBeInTheDocument();
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeInTheDocument();

    // Switch project scope to AI_Research_Lab
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);
    expect(screen.getByText('Switched workspace scope to: AI_Research_Lab')).toBeInTheDocument();

    // Tam's view in AI_Research_Lab must be non-manager (member)
    expect(screen.queryByText(/Member view/)).not.toBeInTheDocument();
    expect(screen.queryByText('Data & AI (Manager)')).not.toBeInTheDocument();

    // Board displays only Tam's task, not Tuan Anh's task
    expect(
      await screen.findByText('Curate Vietnamese dialogue dataset for fine-tuning'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Organize tasks/ })).not.toBeInTheDocument();
    expect(await sidebar().findByText('Member')).toBeInTheDocument();
    expect(sidebar().queryByText('Manager')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Evaluate LoRA rank hyperparameters on Qwen2.5'),
    ).not.toBeInTheDocument();

    // Filter dropdown defaults to Minh Tam (you)
    const filterSelect = screen.getByLabelText('Filter by member');
    expect(filterSelect).toHaveTextContent('Minh Tam (you)');
    await userEvent.click(switcher);
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /All Projects/ }));
    expect(screen.getByText('Switched workspace scope to: All Projects')).toBeInTheDocument();
    expect(sidebar().queryByText(/^(Manager|Member|All Projects)$/)).not.toBeInTheDocument();
    expect(sidebar().getByText(MEMBERS[0].name)).toBeInTheDocument();
  });

  it('shows extracted candidates to a manager and hides Task extraction after switching to a member project', async () => {
    mockWorkspaceApis({ 1: 'manager', 2: 'member' });
    vi.spyOn(api.extraction, 'listExtractedTasks').mockResolvedValue([
      {
        id: 1,
        title: 'Write User Interview section in PA0 report',
        projectId: 1,
        description: '',
        resources: [],
        parentRef: null,
        status: null,
        assigneeId: 8,
        dueDate: '2026-10-25',
        confirmed: false,
        memberReady: false,
        purpose_id: null,
        sprint_id: null,
      },
    ]);
    renderApp('/extraction', { role: 'manager', member: MEMBERS[0] });

    expect(
      await screen.findByRole('heading', { name: 'Review the tasks the AI found' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Write User Interview section in PA0 report'),
    ).toBeInTheDocument();

    // Switch project scope to AI_Research_Lab where Tam is only a member
    const switcher = screen.getByTitle('Switch project or add one from Discord / Telegram');
    await userEvent.click(switcher);
    const aiLabOption = await screen.findByRole('menuitemradio', { name: /AI_Research_Lab/ });
    await userEvent.click(aiLabOption);

    // Tam is only a member there, so Task extraction disappears
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Task extraction/i })).not.toBeInTheDocument();
  });
});

describe('Invitations view', () => {
  const note = 'Sam invited you to join Zalo AI Challenge as a member.';
  const createdAt = '2026-12-28T09:00:00Z';

  /** One pending invitation, already seen so the pop-up stays closed, and one task card. */
  function mockInvitation(unread = false) {
    const card: InboxEntry = {
      id: 91,
      kind: 'project_invitation',
      recipientId: 7,
      projectId: 42,
      taskId: null,
      note,
      invitationStatus: 'pending',
      createdAt,
      unread,
    };
    const taskCard: InboxEntry = {
      id: 92,
      kind: 'task',
      event: 'assigned',
      recipientId: 7,
      projectId: 1,
      taskId: 101,
      taskTitle: 'Review interactive prototype HTML draft',
      dueDate: null,
      actorId: 8,
      note: null,
      createdAt,
      unread: true,
    };
    const notification: AppNotification = {
      id: 91,
      type: 'info',
      unread,
      title: 'Project invitation',
      body: note,
      time: createdAt,
      user_id: 7,
      project_id: 42,
      task_id: null,
      invitationStatus: 'pending',
    };
    vi.spyOn(api.inbox, 'listInbox').mockResolvedValue([card, taskCard]);
    vi.spyOn(api.notifications, 'listNotifications').mockResolvedValue([notification]);
  }

  const session = { role: 'member' as const, member: MEMBERS[0] };
  const switcher = () => screen.getByTitle('Switch project or add one from Discord / Telegram');
  const choose = async (name: RegExp) => {
    await userEvent.click(switcher());
    await userEvent.click(await screen.findByRole('menuitemradio', { name }));
  };
  const inboxLink = () => screen.getByRole('link', { name: /^Notifications/ });

  it('keeps invitations out of a single project and lists only them in their own view', async () => {
    mockWorkspaceApis({ 1: 'member', 2: 'member' });
    mockInvitation(true);
    renderApp('/notifications', session);
    // The pop-up still announces the invitation in any view.
    const dialog = await screen.findByRole('dialog', { name: 'Project invitation' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review later' }));

    expect(await screen.findByRole('button', { name: 'All 1' })).toBeVisible();
    expect(screen.getByText('Review interactive prototype HTML draft')).toBeVisible();
    expect(screen.queryByText(note)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Invitations/ })).toBeNull();
    expect(inboxLink()).toHaveTextContent('1');
    expect(within(switcher()).getByLabelText('1 pending invitation')).toBeVisible();

    await choose(/^All Projects/);
    expect(await screen.findByText(note)).toBeVisible();
    expect(inboxLink()).toHaveTextContent('2');
    await userEvent.click(screen.getByRole('button', { name: 'Invitations 1' }));
    expect(screen.queryByText('Review interactive prototype HTML draft')).toBeNull();

    // The chosen tab does not exist here, so the list goes back to everything.
    await choose(/^CS300_Project/);
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeVisible();
    expect(screen.getByRole('button', { name: 'All 1' })).toHaveAttribute('aria-pressed', 'true');

    await choose(/^Invitations 1 pending/);
    expect(await screen.findByText(note)).toBeVisible();
    expect(screen.queryByText('Review interactive prototype HTML draft')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    expect(inboxLink()).toHaveTextContent('1');
  });

  it('opens Notifications from another screen and asks for a project elsewhere', async () => {
    mockWorkspaceApis({ 1: 'manager', 2: 'member' });
    mockInvitation();
    const listTasks = vi.mocked(api.tasks.listTasks);
    renderApp('/tasks', { role: 'manager', member: MEMBERS[0] });
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeVisible();

    await choose(/^Invitations/);
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeVisible();
    expect(await screen.findByText(note)).toBeVisible();
    expect(screen.queryByRole('link', { name: /Task extraction|Project settings/ })).toBeNull();

    for (const name of ['Task board', 'Performance review', 'AI summary', 'Dashboard']) {
      await userEvent.click(screen.getByRole('link', { name }));
      expect(await screen.findByRole('heading', { name })).toBeVisible();
      expect(screen.getByText('Pick a project first')).toBeVisible();
    }
    expect(listTasks.mock.calls.every(([, projectId]) => Number.isInteger(projectId))).toBe(true);

    // Choosing the view that is already selected still leads to the invitations.
    await choose(/^Invitations/);
    expect(await screen.findByText(note)).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Task board' }));
    await userEvent.click(await screen.findByRole('button', { name: 'View invitations' }));
    expect(await screen.findByText(note)).toBeVisible();

    await userEvent.click(screen.getByRole('link', { name: 'Task board' }));
    await choose(/^CS300_Project/);
    expect(await screen.findByText('Review interactive prototype HTML draft')).toBeVisible();
    expect(screen.queryByText('Pick a project first')).toBeNull();
  });

  it('sends managers-only screens to the dashboard, which still finishes adding a project', async () => {
    mockWorkspaceApis({ 1: 'manager' });
    mockInvitation();
    vi.spyOn(api.projects, 'getRoles').mockResolvedValue([]);
    window.history.replaceState({}, '', '/dashboard?add_bot=success&server_id=555');
    renderApp('/extraction', { role: 'manager', member: MEMBERS[0] });
    act(() => useProjectScopeStore.getState().setScope('INVITATIONS'));

    expect(await screen.findByText('Pick a project first')).toBeInTheDocument();
    expect(await screen.findByRole('dialog', { name: 'Confirm member roles' })).toBeVisible();
    window.history.replaceState({}, '', '/');
  });

  it('is remembered after a reload', async () => {
    mockWorkspaceApis({ 1: 'member', 2: 'member' });
    mockInvitation();
    renderApp('/notifications', session);
    await choose(/^Invitations/);
    expect(await screen.findByText(note)).toBeVisible();
    await waitFor(() => expect(readNavCache(7)?.scope).toBe('INVITATIONS'));
    cleanup();

    vi.resetModules();
    const { useProjectScopeStore: reloaded } = await import('@/stores/projectScopeStore');
    expect(reloaded.getState().chosenScope).toBe('INVITATIONS');
  });
});
