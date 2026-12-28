import { installSettingsTransport, restoreSettingsTransport } from '@/test/settingsTransport';
import axios, { AxiosError, AxiosHeaders } from 'axios';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { api } from '@/services/api';
import { getProjectSettings, type ProjectSettingsResponse } from '@/services/api/projectSettings';
import { resetProjectApiKeyMock } from '@/test/fixtures/projectApiKey.mock';
import { useSessionStore } from '@/stores/sessionStore';
import { renderApp } from '@/test/renderApp';
import { ProjectSettingsScreen } from './index';

function renderSettings(projectId = 1) {
  if (!useSessionStore.getState().session) {
    useSessionStore.getState().setSession({
      role: 'manager',
      member: {
        id: 7,
        name: 'manager',
        fullName: 'Minh Tâm',
        initials: 'MT',
        avatarColor: '#4361ee',
      },
      token: 'test-token',
    });
  }
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter>
        <ProjectSettingsScreen userId={7} projectId={projectId} />
      </MemoryRouter>
    </AppProviders>,
  );
}

const savebar = () => screen.getByRole('region', { name: 'Unsaved changes' });
const noSavebar = () => screen.queryByRole('region', { name: 'Unsaved changes' });

describe('project settings screen', () => {
  beforeEach(() => {
    installSettingsTransport();
    resetProjectApiKeyMock();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('opens the frontend route directly after the project and manager role load', async () => {
    const list = vi.spyOn(api.projects, 'listProjects').mockResolvedValue([
      {
        id: 42,
        name: 'Research Lab',
        shortName: 'Lab',
        platform: 'Telegram',
        channel: '123456789012345678',
        description: '',
        purposes: [],
        tone: 'purple',
      },
    ]);
    const role = vi.spyOn(api.projects, 'getProjectRole').mockResolvedValue({ role: 'manager' });
    const sidebarReads = [
      vi.spyOn(api.inbox, 'listInbox').mockResolvedValue([]),
      vi.spyOn(api.notifications, 'listNotifications').mockResolvedValue([]),
      vi.spyOn(api.tasks, 'listTasks').mockResolvedValue([]),
      vi.spyOn(api.extraction, 'listExtractedTasks').mockResolvedValue([]),
      vi.spyOn(api.reminders, 'listPendingCheckIns').mockResolvedValue([]),
    ];
    try {
      installSettingsTransport([{ id: 42, name: 'Research Lab', shortName: 'Lab', platform: 'Telegram', channel: '123456789012345678', description: '', purposes: [], tone: 'purple' }]);
      renderApp('/project-settings', {
        role: 'manager',
        member: {
          id: 7,
          name: 'manager',
          fullName: 'Minh Tâm',
          initials: 'MT',
          avatarColor: '#4361ee',
        },
      });

      expect(await screen.findByLabelText('Project name')).toHaveValue('Research Lab');
      expect(role).toHaveBeenCalledWith(7, 42);
      expect(screen.getByRole('link', { name: 'Project settings' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(screen.queryByText('123456789012345678')).not.toBeInTheDocument();
      expect(screen.queryByText(/Preview mode uses a sample team/)).not.toBeInTheDocument();
      const aiLimits = within(screen.getByRole('region', { name: 'AI usage limits' }));
      expect(aiLimits.getByLabelText('LLM cooldown')).toHaveValue(30);
      expect(aiLimits.getByLabelText('Maximum messages per run')).toHaveValue(200);

      const user = userEvent.setup();
      await user.hover(screen.getByRole('button', { name: 'Help for Chat summaries' }));
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'Set the check interval to at least 30 minutes.',
      );
    } finally {
      list.mockRestore();
      role.mockRestore();
      sidebarReads.forEach((mock) => mock.mockRestore());
    }
  });

  it('shows the project details, automation rules, and team', async () => {
    renderSettings();

    expect(await screen.findByLabelText('Project name')).toHaveValue('UniFlow Release');
    // All settings sections and rules are visible.
    for (const heading of [
      'General settings',
      'AI usage limits',
      'Automation',
      'Task suggestions',
      'Chat summaries',
      'Reminders',
      'Team',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    expect(screen.queryByRole('heading', { name: 'Shared AI limits' })).not.toBeInTheDocument();
    expect(screen.queryByText('#general')).not.toBeInTheDocument();
    expect(await screen.findByText('Minh Tâm')).toBeInTheDocument();
  });

  it('walks a Telegram manager through both topic settings', async () => {
    renderSettings(2);

    const note = await screen.findByRole('note', { name: 'Telegram Setup' });
    expect(note).toHaveTextContent('Topic permissions required');
    expect(note).toHaveTextContent('Promote the bot to Admin with Manage topics enabled.');
    expect(note).toHaveTextContent('Turn on Topics for the group and save.');
    const paths = within(note)
      .getAllByRole('list')
      .slice(1)
      .map((path) =>
        within(path)
          .getAllByRole('listitem')
          .map((stop) => stop.textContent),
      );
    expect(paths).toEqual([
      ['Group Settings', 'Administrators', 'Add Admin'],
      ['Group Settings', 'Edit', 'Topics'],
    ]);
  });

  it('leaves the Telegram setup out of a Discord project', async () => {
    renderSettings(1);
    await screen.findByRole('heading', { name: 'Automation' });
    expect(screen.queryByRole('note', { name: 'Telegram Setup' })).not.toBeInTheDocument();
  });

  it('starts with both automations off and still saves shared AI limits', async () => {
    renderSettings();
    await screen.findByLabelText('Project name');
    const general = within(screen.getByRole('region', { name: 'General settings' }));
    const aiLimits = within(screen.getByRole('region', { name: 'AI usage limits' }));
    const automation = within(screen.getByRole('region', { name: 'Automation' }));

    expect(automation.getByRole('switch', { name: 'Task suggestions' })).not.toBeChecked();
    expect(automation.getByRole('switch', { name: 'Chat summaries' })).not.toBeChecked();
    expect(automation.getByLabelText('Check for new messages every')).toBeDisabled();
    expect(automation.getByLabelText('Check for summaries every')).toBeDisabled();
    expect(automation.queryByLabelText('Maximum messages per run')).not.toBeInTheDocument();
    expect(general.queryByLabelText('LLM cooldown')).not.toBeInTheDocument();
    expect(general.queryByLabelText('Maximum messages per run')).not.toBeInTheDocument();

    const messageLimit = aiLimits.getByLabelText('Maximum messages per run');
    const cooldown = aiLimits.getByLabelText('LLM cooldown');
    expect(messageLimit).toHaveValue(200);
    expect(cooldown).toHaveValue(30);
    await userEvent.clear(messageLimit);
    await userEvent.type(messageLimit, '80');
    await userEvent.clear(cooldown);
    await userEvent.type(cooldown, '50');
    await userEvent.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    await act(async () => {
      expect(await getProjectSettings(1, 1)).toMatchObject({
        autoExtractEnabled: false,
        autoSummaryEnabled: false,
        maxMessagesPerRun: 80,
        llmCooldownMinutes: 50,
      });
    });
  });

  it('loads and saves the AI usage limits through the REST adapter', async () => {
    useSessionStore.getState().setSession({
      role: 'manager',
      member: {
        id: 7,
        name: 'manager',
        fullName: 'Minh Tâm',
        initials: 'MT',
        avatarColor: '#4361ee',
      },
      token: 'project-settings-test',
    });
    const channelId = '123456789012345678';
    const response: ProjectSettingsResponse = {
      project_id: 1,
      name: 'Research Lab',
      platform: 'Discord',
      channel: channelId,
      member_count: 0,
      auto_extract_enabled: false,
      auto_extract_interval_minutes: 60,
      auto_summary_enabled: false,
      auto_summary_interval_minutes: 60,
      max_messages_per_llm_run: 190,
      llm_cooldown_minutes: 45,
      reminder_interval_minutes: 1440,
    };
    let stored = response;
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url) => ({
      data: url.endsWith('/projects/1/settings') ? stored : [],
    }));
    const savedLimits = { max_messages_per_llm_run: 80, llm_cooldown_minutes: 60 };
    const patch = vi.spyOn(axios, 'patch').mockImplementation(async () => {
      stored = { ...response, ...savedLimits };
      return { data: stored };
    });

    try {
      const user = userEvent.setup();
      renderSettings();
      const aiLimits = await screen.findByRole('region', { name: 'AI usage limits' });
      const messageLimit = within(aiLimits).getByLabelText('Maximum messages per run');
      const cooldown = within(aiLimits).getByLabelText('LLM cooldown');
      expect(messageLimit).toHaveValue(190);
      expect(cooldown).toHaveValue(45);
      expect(screen.queryByText(channelId)).not.toBeInTheDocument();

      await user.clear(messageLimit);
      await user.type(messageLimit, '80');
      await user.clear(cooldown);
      await user.type(cooldown, '60');
      await user.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
      expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
      expect(patch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/7\/projects\/1\/settings$/),
        savedLimits,
        { headers: { Authorization: 'Bearer project-settings-test' } },
      );
    } finally {
      get.mockRestore();
      patch.mockRestore();
    }
  });

  it('refreshes both REST resources when the server rejects a stale unlocked policy', async () => {
    localStorage.setItem('auth_token', 'project-settings-test');

    let unlocked = true;
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      if (url.endsWith('/projects/1/ai-keys')) {
        return { data: { limits_unlocked: unlocked, keys: [{ id: 4, key_hint: 'AQ.A…Aq01' }] } };
      }
      if (url.endsWith('/projects/1/settings')) {
        return {
          data: {
            project_id: 1,
            name: 'Research Lab',
            platform: 'Discord',
            channel: null,
            member_count: 0,
            auto_extract_enabled: false,
            auto_extract_interval_minutes: 60,
            auto_summary_enabled: false,
            auto_summary_interval_minutes: 60,
            max_messages_per_llm_run: 200,
            llm_cooldown_minutes: unlocked ? 5 : 60,
            reminder_interval_minutes: 1440,
          } satisfies ProjectSettingsResponse,
        };
      }
      return { data: [] };
    });
    const patch = vi.spyOn(axios, 'patch').mockImplementation(async () => {
      unlocked = false;
      const headers = new AxiosHeaders();
      const config = { headers };
      throw new AxiosError('AI limits locked', undefined, config, undefined, {
        status: 422,
        statusText: 'Unprocessable Content',
        headers,
        config,
        data: { code: 'ai_limits_locked', detail: 'Shared AI limits apply.' },
      });
    });

    try {
      const user = userEvent.setup();
      renderSettings();
      await screen.findByText('Using your project’s keys');
      const cooldown = screen.getByLabelText('LLM cooldown');
      expect(cooldown).toHaveValue(5);
      await user.clear(cooldown);
      await user.type(cooldown, '8');
      await user.click(within(savebar()).getByRole('button', { name: 'Save changes' }));

      expect(await screen.findByText('Using UniFlow’s shared keys, not yours')).toBeInTheDocument();
      expect(await within(savebar()).findByText('Shared AI limits apply.')).toBeInTheDocument();
      expect(cooldown).toHaveValue(8);
      await user.click(within(savebar()).getByRole('button', { name: 'Discard' }));
      expect(cooldown).toHaveValue(1);
      expect(screen.getByLabelText('Unit for llm cooldown')).toHaveTextContent('hours');
    } finally {
      get.mockRestore();
      patch.mockRestore();
    }
  });

  it('shows rule details on hover, focus, and activation without changing the draft', async () => {
    const user = userEvent.setup();
    renderSettings();
    const aiHelp = await screen.findByRole('button', { name: 'Help for AI usage limits' });
    const sharedDescription = 'Both AI limits apply to task suggestions and chat summaries.';
    expect(screen.queryByText(sharedDescription)).not.toBeInTheDocument();
    await user.hover(aiHelp);
    const aiTooltip = await screen.findByRole('tooltip');
    expect(aiTooltip).toHaveTextContent(sharedDescription);
    expect(aiTooltip).toHaveTextContent('Enter at least 30 minutes.');
    expect(aiTooltip).toHaveTextContent('Enter 1–200.');
    await user.keyboard('{Escape}');

    const help = await screen.findByRole('button', { name: 'Help for Task suggestions' });

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.hover(help);
    const tooltip = await screen.findByRole('tooltip');
    expect(within(tooltip).getAllByRole('listitem')).toHaveLength(2);
    expect(tooltip).toHaveTextContent('The minimum is 30 minutes.');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    act(() => help.focus());
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(help);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    expect(noSavebar()).not.toBeInTheDocument();
  });

  it('saves the project name through the same save bar as everything else', async () => {
    renderSettings();
    const name = await screen.findByLabelText('Project name');

    await userEvent.clear(name);
    await userEvent.type(name, 'Release 2.0');
    expect(within(savebar()).getByText('1 unsaved change')).toBeInTheDocument();

    await userEvent.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(noSavebar()).not.toBeInTheDocument();
    expect(screen.getByLabelText('Project name')).toHaveValue('Release 2.0');
  });

  it('saves a project name, an enabled automation, and its cadence together', async () => {
    renderSettings();
    const name = await screen.findByLabelText('Project name');

    await userEvent.clear(name);
    await userEvent.type(name, 'Release 2.0');
    await userEvent.click(screen.getByRole('switch', { name: 'Task suggestions' }));
    const interval = screen.getByLabelText('Check for new messages every');
    await userEvent.clear(interval);
    await userEvent.type(interval, '90');

    expect(within(savebar()).getByText('3 unsaved changes')).toBeInTheDocument();
    await userEvent.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Task suggestions' })).toBeChecked();
    expect(screen.getByLabelText('Check for new messages every')).toHaveValue(90);
  });

  it('reads 1440 minutes as one day', async () => {
    renderSettings();
    const reminder = await screen.findByLabelText('Check for inactive tasks every');
    expect(reminder).toHaveValue(1);
    expect(screen.getByLabelText('Unit for check for inactive tasks every')).toHaveTextContent(
      'days',
    );
  });

  it('refuses a blank project name', async () => {
    renderSettings();
    const name = await screen.findByLabelText('Project name');

    await userEvent.clear(name);
    expect(await screen.findByText('Enter a project name.')).toBeInTheDocument();
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('saves a 30-minute summary interval and shows an error below 30 minutes', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole('switch', { name: 'Chat summaries' }));
    await user.click(screen.getByLabelText('Unit for check for summaries every'));
    await user.click(screen.getByRole('option', { name: 'minutes' }));
    const interval = screen.getByLabelText('Check for summaries every');
    await user.clear(interval);
    await user.type(interval, '29');
    expect(screen.getByText(/Summaries must be at least 30 minutes/)).toBeInTheDocument();
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await user.clear(interval);
    await user.type(interval, '30');
    await user.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(interval).toHaveValue(30);
  });

  it('admits exactly 30 minutes for extraction and reminders', async () => {
    renderSettings();
    await userEvent.click(await screen.findByRole('switch', { name: 'Task suggestions' }));
    const interval = await screen.findByLabelText('Check for new messages every');

    await userEvent.clear(interval);
    await userEvent.type(interval, '30');
    expect(screen.queryByText(/Extraction runs must be/)).not.toBeInTheDocument();

    const reminder = screen.getByLabelText('Check for inactive tasks every');
    await userEvent.click(screen.getByLabelText('Unit for check for inactive tasks every'));
    await userEvent.click(screen.getByRole('option', { name: 'minutes' }));
    await userEvent.clear(reminder);
    await userEvent.type(reminder, '29');
    expect(await screen.findByText('Reminders must be at least 30 minutes.')).toBeInTheDocument();
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await userEvent.clear(reminder);
    await userEvent.type(reminder, '30');
    expect(screen.queryByText('Reminders must be at least 30 minutes.')).not.toBeInTheDocument();
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('discards every pending change at once', async () => {
    renderSettings();
    await userEvent.click(await screen.findByRole('switch', { name: 'Task suggestions' }));
    const interval = await screen.findByLabelText('Check for new messages every');

    await userEvent.clear(interval);
    await userEvent.type(interval, '120');
    await userEvent.click(screen.getByRole('switch', { name: 'Chat summaries' }));
    expect(within(savebar()).getByText('3 unsaved changes')).toBeInTheDocument();

    await userEvent.click(within(savebar()).getByRole('button', { name: 'Discard' }));
    expect(noSavebar()).not.toBeInTheDocument();
    // Back to the default hour, which the field states as "1" beside its hours unit.
    expect(screen.getByLabelText('Check for new messages every')).toHaveValue(1);
    expect(screen.getByLabelText('Unit for check for new messages every')).toHaveTextContent(
      'hours',
    );
    expect(screen.getByRole('switch', { name: 'Task suggestions' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Chat summaries' })).not.toBeChecked();
  });

  it('selects a new platform member, reviews the assignment, and sends an invitation', async () => {
    renderSettings();
    await screen.findByText('5 members');

    await userEvent.click(screen.getByRole('button', { name: 'Invite member' }));
    expect(
      await screen.findByRole('heading', { name: 'Select project members' }),
    ).toBeInTheDocument();

    const memberCheckbox = screen.getByRole('checkbox', { name: 'Add duy' });
    const memberRow = memberCheckbox.closest<HTMLElement>('.participant-row');
    if (!memberRow) throw new Error('Selected member row was not rendered.');
    await userEvent.click(memberCheckbox);
    await userEvent.type(within(memberRow!).getByPlaceholderText('Enter username'), 'duy');
    await userEvent.click(await screen.findByRole('button', { name: 'duy' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review assignments →' }));
    expect(
      await screen.findByText('1 member will receive an invitation to join the project.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Send invitations' }));
    expect(await screen.findByText('1 invitation sent.')).toBeInTheDocument();
    expect(await screen.findByText('Pending invitation')).toBeInTheDocument();
    expect(screen.getByText('5 members')).toBeInTheDocument();
    expect(noSavebar()).not.toBeInTheDocument();
  });

  it('does not offer platform members already in the project', async () => {
    const listPlatformMembers = vi
      .spyOn(api.projectSettings, 'listPlatformMembers')
      .mockResolvedValue([
        { id: '1007', name: 'manager' },
        { id: '1008', name: 'member' },
        { id: '1009', name: 'khang' },
        { id: '1010', name: 'ngoc' },
        { id: '1011', name: 'phat' },
      ]);
    try {
      renderSettings();
      await screen.findByText('5 members');
      await userEvent.click(screen.getByRole('button', { name: 'Invite member' }));
      expect(
        await screen.findByText('No new members were found in this Discord server.'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    } finally {
      listPlatformMembers.mockRestore();
    }
  });

  it('invites a current Telegram administrator through the member review flow', async () => {
    renderSettings(2);
    await screen.findByText('5 members');

    // A Telegram project shows two notes: the bot setup steps and this one, so the
    // note is found by what it says rather than by its role alone.
    expect(
      await screen.findByText('Only current Telegram group administrators are available to add.'),
    ).toHaveAttribute('role', 'note');
    await userEvent.click(screen.getByRole('button', { name: 'Invite member' }));
    expect(
      await screen.findByRole('heading', { name: 'Select project members' }),
    ).toBeInTheDocument();

    const adminCheckbox = screen.getByRole('checkbox', { name: 'Add duy' });
    const adminRow = adminCheckbox.closest<HTMLElement>('.participant-row');
    if (!adminRow) throw new Error('Telegram administrator row was not rendered.');
    expect(adminRow).toHaveTextContent('administrator');
    await userEvent.click(adminCheckbox);
    await userEvent.type(within(adminRow).getByPlaceholderText('Enter username'), 'duy');
    await userEvent.click(await screen.findByRole('button', { name: 'duy' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review assignments →' }));
    expect(
      await screen.findByText('1 member will receive an invitation to join the project.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send invitations' }));

    expect(await screen.findByText('1 invitation sent.')).toBeInTheDocument();
    expect(await screen.findByText('Pending invitation')).toBeInTheDocument();
    expect(screen.getByText('5 members')).toBeInTheDocument();
  });

  it('confirms that removing someone also deletes all of their project tasks', async () => {
    renderSettings();
    await screen.findByText('Thu Linh');

    await userEvent.click(screen.getByRole('button', { name: 'Remove Thu Linh' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'All of their project tasks will be permanently deleted, regardless of status.',
    );

    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Thu Linh was removed from the project.')).toBeInTheDocument();
    expect(await screen.findByText('4 members')).toBeInTheDocument();
  });

  it('offers no remove button for a manager', async () => {
    renderSettings();
    await screen.findByText('Minh Tâm');
    expect(screen.queryByRole('button', { name: /Remove Minh Tâm/ })).not.toBeInTheDocument();
  });
});

afterEach(restoreSettingsTransport);
