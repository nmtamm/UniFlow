// Renders the settings screen against the contract mock (the flag is off in tests), so
// these cover the wiring the pure logic tests cannot: the single save bar, the bounds,
// and the membership actions that apply immediately.
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { api } from '@/services/api';
import { getProjectSettings } from '@/services/api/projectSettings';
import { renderApp } from '@/test/renderApp';
import { ProjectSettingsScreen } from './index';

function renderSettings(projectId = 1) {
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter>
        <ProjectSettingsScreen projectId={projectId} />
      </MemoryRouter>
    </AppProviders>,
  );
}

const savebar = () => screen.getByRole('region', { name: 'Unsaved changes' });
const noSavebar = () => screen.queryByRole('region', { name: 'Unsaved changes' });

describe('project settings screen', () => {
  it('opens the frontend route directly after the project and manager role load', async () => {
    const list = vi.spyOn(api.projects, 'listProjects').mockResolvedValue([
      {
        id: 42,
        name: 'Research Lab',
        shortName: 'Lab',
        platform: 'Telegram',
        channel: '',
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
      expect(screen.getByText('Telegram channel details unavailable')).toBeInTheDocument();
      expect(screen.getByText(/Preview mode uses a sample team/)).toBeInTheDocument();
      expect(screen.getByLabelText('Maximum new messages')).toHaveValue(200);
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
      'Project details',
      'Automation',
      'Task suggestions',
      'Chat summaries',
      'Reminders',
      'Team',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    expect(screen.queryByRole('heading', { name: 'Shared AI limits' })).not.toBeInTheDocument();
    expect(screen.getByText('#general')).toBeInTheDocument();
    expect(await screen.findByText('Minh Tâm')).toBeInTheDocument();
  });

  it('lets managers set and save a message limit after enabling chat summaries', async () => {
    renderSettings();
    await screen.findByLabelText('Project name');

    expect(screen.getByLabelText('Check for summaries every')).toBeDisabled();
    const messageLimit = screen.getByLabelText('Maximum new messages');
    expect(messageLimit).toHaveValue(200);
    expect(messageLimit).toBeDisabled();

    await userEvent.click(screen.getByRole('switch', { name: 'Chat summaries' }));
    expect(screen.getByLabelText('Check for summaries every')).toBeEnabled();
    await userEvent.clear(messageLimit);
    await userEvent.type(messageLimit, '80');
    await userEvent.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    await act(async () => {
      expect(await getProjectSettings(1)).toHaveProperty('summaryMaxMessages', 80);
    });
  });

  it('shows rule details on hover, focus, and activation without changing the draft', async () => {
    const user = userEvent.setup();
    renderSettings();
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

  it('counts a name and a cadence edit as two changes, and saves both at once', async () => {
    renderSettings();
    const name = await screen.findByLabelText('Project name');

    await userEvent.clear(name);
    await userEvent.type(name, 'Release 2.0');
    const interval = screen.getByLabelText('Check for new messages every');
    await userEvent.clear(interval);
    await userEvent.type(interval, '90');

    expect(within(savebar()).getByText('2 unsaved changes')).toBeInTheDocument();
    await userEvent.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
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

  it('admits exactly 30 minutes for extraction but not for reminders', async () => {
    renderSettings();
    const interval = await screen.findByLabelText('Check for new messages every');

    await userEvent.clear(interval);
    await userEvent.type(interval, '30');
    expect(screen.queryByText(/Extraction runs must be/)).not.toBeInTheDocument();

    const reminder = screen.getByLabelText('Check for inactive tasks every');
    await userEvent.click(screen.getByLabelText('Unit for check for inactive tasks every'));
    await userEvent.click(screen.getByRole('option', { name: 'minutes' }));
    await userEvent.clear(reminder);
    await userEvent.type(reminder, '30');
    expect(await screen.findByText('Reminders must be at least 31 minutes.')).toBeInTheDocument();
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('discards every pending change at once', async () => {
    renderSettings();
    const interval = await screen.findByLabelText('Check for new messages every');

    await userEvent.clear(interval);
    await userEvent.type(interval, '120');
    await userEvent.click(screen.getByRole('switch', { name: 'Chat summaries' }));
    expect(within(savebar()).getByText('2 unsaved changes')).toBeInTheDocument();

    await userEvent.click(within(savebar()).getByRole('button', { name: 'Discard' }));
    expect(noSavebar()).not.toBeInTheDocument();
    expect(screen.getByLabelText('Check for new messages every')).toHaveValue(30);
    expect(screen.getByRole('switch', { name: 'Chat summaries' })).not.toBeChecked();
  });

  it('adds someone by username without touching the save bar', async () => {
    renderSettings();
    await screen.findByText('5 members');

    await userEvent.type(screen.getByLabelText('UniFlow username'), 'duy');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));

    expect(await screen.findByText('Quang Duy joined the project.')).toBeInTheDocument();
    expect(await screen.findByText('6 members')).toBeInTheDocument();
    expect(noSavebar()).not.toBeInTheDocument();
  });

  it('explains why an unknown username cannot be added', async () => {
    renderSettings();
    await screen.findByText('5 members');

    await userEvent.type(screen.getByLabelText('UniFlow username'), 'nobody');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No account is named nobody.');
  });

  it('confirms before removing someone, and says what happens to their tasks', async () => {
    renderSettings();
    await screen.findByText('Thu Linh');

    await userEvent.click(screen.getByRole('button', { name: 'Remove Thu Linh' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('becomes unassigned');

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
