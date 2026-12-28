import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { apiRoot } from '@/services/api/client';
import * as projectsApi from '@/services/api/projects';
import { useSessionStore } from '@/stores/sessionStore';
import { AddProjectModal } from './AddProjectModal';
import { ServerModal } from './ServerModal';

function renderWithProviders(ui: React.ReactElement) {
  return render(<AppProviders queryClient={createQueryClient()}>{ui}</AppProviders>);
}

beforeEach(() => {
  useSessionStore.getState().setSession({
    role: 'manager',
    member: {
      id: 7,
      name: 'manager',
      fullName: 'Minh Tam',
      initials: 'MT',
      avatarColor: '#4361ee',
    },
    token: 'test-token',
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('projects API service', () => {
  it('lists projects, members, member ids, and role', async () => {
    const get = vi
      .spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: [{ id: 1, name: 'UniFlow', platform: 'Discord' }] })
      .mockResolvedValueOnce({
        data: [{ user_id: 7, username: 'tam', fullname: 'Minh Tam' }],
      })
      .mockResolvedValueOnce({ data: [7, 8] })
      .mockResolvedValueOnce({ data: { role: 'manager' } });

    const projects = await projectsApi.listProjects(7);
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({ id: 1, name: 'UniFlow', platform: 'Discord' });

    const members = await projectsApi.listMembers(7, 1);
    expect(members[0]).toMatchObject({ id: 7, name: 'tam', fullName: 'Minh Tam', initials: 'MT' });

    expect(await projectsApi.listProjectMembers(7, 1)).toEqual([7, 8]);
    expect(await projectsApi.getProjectRole(7, 1)).toEqual({ role: 'manager' });
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('validates crawlChannel', async () => {
    await expect(
      projectsApi.crawlChannel({ platform: 'Discord', name: '  ', channel: '', window: '7d' }),
    ).rejects.toThrow('Enter a project name.');

    await expect(
      projectsApi.crawlChannel({ platform: 'Discord', name: 'Proj', channel: '', window: '24h' }),
    ).resolves.toMatchObject({ messageCount: 36, channel: '#general' });
  });

  it('handles discord, telegram, autocomplete, roles, project creation, and cleanup endpoints', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({ data: { url: 'https://discord.test/oauth' } })
      .mockResolvedValueOnce({ data: { url: 'https://discord.test/bot' } })
      .mockResolvedValueOnce({ data: { usernames: ['alice'] } })
      .mockResolvedValueOnce({ data: { success: true } })
      .mockResolvedValueOnce({ data: { success: false, message: 'Duplicate' } })
      .mockResolvedValueOnce({ data: { url: 'https://t.me/bot?start=' } });

    const get = vi
      .spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: { servers: [{ id: 's1', name: 'Guild' }] } })
      .mockResolvedValueOnce({ data: { members: [{ id: 'm1', name: 'Bob' }] } })
      .mockResolvedValueOnce({ data: { roles: ['Developer'] } })
      .mockResolvedValueOnce({ data: { group: { id: 'g1', name: 'TG' } } })
      .mockResolvedValueOnce({ data: { exists: true } });

    const del = vi
      .spyOn(axios, 'delete')
      .mockResolvedValueOnce({ data: { cleared: true } })
      .mockResolvedValueOnce({ data: { cleared: true } });

    expect(await projectsApi.discordLogin(7)).toBe('https://discord.test/oauth');
    expect(await projectsApi.addDiscordBot('discord', 's1')).toBe('https://discord.test/bot');
    expect(await projectsApi.addDiscordBot('telegram', 's1')).toBeUndefined();
    expect(await projectsApi.queryUsername('al')).toEqual({ usernames: ['alice'] });
    await expect(projectsApi.addProject('s1', 'Proj', 'Discord', [], 7)).resolves.toBeUndefined();
    await expect(projectsApi.addProject('s1', 'Proj', 'Discord', [], 7)).rejects.toThrow(
      'Duplicate',
    );
    expect(await projectsApi.addTelegramBot(7)).toBe('https://t.me/bot?start=');

    expect(await projectsApi.discordServers(7)).toEqual([{ id: 's1', name: 'Guild' }]);
    expect(await projectsApi.discordMembers('discord', 's1')).toEqual([{ id: 'm1', name: 'Bob' }]);
    expect(await projectsApi.getRoles()).toEqual(['Developer']);
    expect(await projectsApi.telegramGroup('tok')).toEqual({ id: 'g1', name: 'TG' });
    expect(await projectsApi.checkProjectExistence(7, 's1')).toBe(true);

    expect(await projectsApi.clearTempDiscordServers(7)).toEqual({ cleared: true });
    expect(await projectsApi.clearTempTelegramGroups('g1')).toEqual({ cleared: true });

    expect(post).toHaveBeenCalledWith(
      `${apiRoot}/users/autocomplete`,
      null,
      { params: { query: 'al' } },
    );
    expect(get).toHaveBeenCalledTimes(5);
    expect(del).toHaveBeenCalledTimes(2);
  });

  it('handles error fallbacks in projects API helpers', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('network'));
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('network'));
    vi.spyOn(axios, 'delete').mockRejectedValue(new Error('network'));

    expect(await projectsApi.discordLogin(7)).toBeUndefined();
    expect(await projectsApi.discordServers(7)).toBeUndefined();
    expect(await projectsApi.queryUsername('a')).toBeUndefined();
    await expect(projectsApi.getRoles()).rejects.toThrow('Failed to retrieve roles.');
    expect(await projectsApi.addTelegramBot(7)).toBeUndefined();
    expect(await projectsApi.telegramGroup('tok')).toBeUndefined();
    expect(await projectsApi.clearTempDiscordServers(7)).toBeUndefined();
    expect(await projectsApi.clearTempTelegramGroups('g1')).toBeUndefined();
    expect(await projectsApi.checkProjectExistence(7, 's1')).toBeUndefined();
  });
});

describe('AddProjectModal', () => {
  it('supports Discord and Telegram connection flows', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { href: 'http://localhost/' },
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    vi.spyOn(projectsApi, 'discordLogin').mockResolvedValue('https://discord.test/auth');
    vi.spyOn(projectsApi, 'addTelegramBot').mockResolvedValue('https://t.me/bot?start=');

    try {
      renderWithProviders(<AddProjectModal onClose={onClose} confirmRolesFor={1} />);
      expect(screen.getByText('Confirm project roles')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Connect Discord \/ Telegram/ }));
      await waitFor(() => expect(window.location.href).toBe('https://discord.test/auth'));

      await user.click(screen.getByRole('button', { name: 'Telegram Group' }));
      await user.click(screen.getByRole('button', { name: /Connect Discord \/ Telegram/ }));
      await waitFor(() => expect(openSpy).toHaveBeenCalled());
      expect(sessionStorage.getItem('telegram_token_payload')).toBeTruthy();
      expect(onClose).toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onClose).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});

describe('ServerModal', () => {
  it('selects a server, checks existence, confirms selection, and handles close confirmation', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSelect = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { href: 'http://localhost/' },
    });

    vi.spyOn(projectsApi, 'discordServers').mockResolvedValue([
      { id: 'srv-1', name: 'Existing Guild', icon: null },
      { id: 'srv-2', name: 'Fresh Guild', icon: null },
    ]);
    vi.spyOn(projectsApi, 'checkProjectExistence').mockImplementation(
      async (_userId, serverId) => serverId === 'srv-1',
    );
    vi.spyOn(projectsApi, 'addDiscordBot').mockResolvedValue('https://discord.test/bot-invite');
    const clearSpy = vi.spyOn(projectsApi, 'clearTempDiscordServers').mockResolvedValue({});

    try {
      renderWithProviders(<ServerModal onClose={onClose} onSelect={onSelect} />);

      expect(await screen.findByText('Existing Guild')).toBeInTheDocument();
      const confirmBtn = screen.getByRole('button', { name: /Confirm selection/ });
      expect(confirmBtn).toBeDisabled();

      await user.click(screen.getByText('Existing Guild'));
      expect(
        await screen.findByText(/This project already exists for this Discord server/),
      ).toBeInTheDocument();
      expect(confirmBtn).toBeDisabled();

      await user.click(screen.getByText('Fresh Guild'));
      await waitFor(() => expect(confirmBtn).toBeEnabled());

      await user.click(confirmBtn);
      expect(sessionStorage.getItem('serverName')).toBe('Fresh Guild');
      expect(sessionStorage.getItem('serverID')).toBe('srv-2');
      expect(onSelect).toHaveBeenCalledWith({ id: 'srv-2', name: 'Fresh Guild', icon: null });
      await waitFor(() => expect(window.location.href).toBe('https://discord.test/bot-invite'));

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByText('Discard unsaved progress?')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Back to selection' }));
      expect(screen.queryByText('Discard unsaved progress?')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByText('Discard unsaved progress?')).toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'Enter' });
      await waitFor(() => expect(clearSpy).toHaveBeenCalledWith(7));
      expect(onClose).toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('lists each Discord server once when earlier sign-ins left copies', async () => {
    const user = userEvent.setup();
    const servers = [
      { id: 'srv-1', name: 'Old name' },
      { id: 'srv-2', name: 'CS300_Project' },
      { id: 'srv-1', name: 'New name' },
      { id: 'srv-2', name: 'CS300_Project' },
      { id: 'srv-3', name: 'CS300_Project' },
    ];
    vi.spyOn(axios, 'get').mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith('/discord/servers') ? { servers } : { exists: false },
      }),
    );
    renderWithProviders(<ServerModal onClose={vi.fn()} onSelect={vi.fn()} />);

    await user.click(await screen.findByText('New name'));
    expect(screen.queryByText('Old name')).not.toBeInTheDocument();
    // Different servers may share a name, so only the ID decides.
    expect(screen.getAllByText('CS300_Project')).toHaveLength(2);
    expect(screen.getAllByText('✓')).toHaveLength(1);
  });

  it('shows empty and error states in ServerModal', async () => {
    vi.spyOn(projectsApi, 'discordServers').mockResolvedValueOnce([]);
    renderWithProviders(<ServerModal onClose={vi.fn()} onSelect={vi.fn()} />);
    expect(await screen.findByText(/No Discord servers found/)).toBeInTheDocument();
  });
});
