import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@/services/api';
import { useSessionStore } from '@/stores/sessionStore';
import { DiscordRoleModal } from './DiscordRoleModal';
import { RoleReviewModal } from './RoleReviewModal';
import { TelegramRoleModal } from './TelegramRoleModal';

const members = [{ id: '101', name: 'Chat Alex', roles: [] }];
const roles = [
  { id: 1, name: 'manager' },
  { id: 2, name: 'member' },
];

afterEach(() => vi.restoreAllMocks());

function renderProjectSetup(platform: 'discord' | 'telegram', existingProject = false) {
  useSessionStore.getState().setSession({
    role: 'manager',
    token: 'project-test-session',
    member: {
      id: 7,
      name: 'alex',
      fullName: 'Alex Nguyen',
      initials: 'AN',
      avatarColor: '',
    },
  });
  vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    if (url.endsWith('/roles')) return { data: { roles } };
    if (url.endsWith('/discord/servers/123/members')) return { data: { members } };
    throw new Error(`Unexpected GET ${url}`);
  });
  const save = vi
    .fn<(url: string, data: unknown, config: unknown) => Promise<{ data: { success: boolean } }>>()
    .mockResolvedValue({ data: { success: true } });
  vi.spyOn(axios, 'post').mockImplementation(async (url: string, data, config) => {
    if (url.endsWith('/users/autocomplete')) return { data: { usernames: ['alex'] } };
    if (url.endsWith('/7/projects')) return save(url, data, config);
    throw new Error(`Unexpected POST ${url}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const onClose = vi.fn();
  const props = {
    serverId: '123',
    serverName: platform === 'discord' ? 'Design Server' : 'Design Group',
    platform,
    onClose,
    onConfirm: vi.fn(),
  };

  render(
    <QueryClientProvider client={client}>
      {platform === 'discord' ? (
        <DiscordRoleModal
          {...props}
          prefetchedMembers={existingProject ? members : undefined}
          existingAccountIds={existingProject ? [] : undefined}
        />
      ) : (
        <TelegramRoleModal {...props} members={members} />
      )}
    </QueryClientProvider>,
  );
  return { save, invalidate, onClose, onConfirm: props.onConfirm, projectName: props.serverName };
}

async function reviewAssignments(user: ReturnType<typeof userEvent.setup>) {
  const edit = screen.getByRole('dialog', { name: 'Confirm member roles' });
  const role = await within(edit).findByRole('combobox', { name: 'Role for Chat Alex' });
  await user.selectOptions(role, await within(role).findByRole('option', { name: 'Manager' }));
  await user.type(within(edit).getByPlaceholderText('Enter username'), 'al');
  await user.click(await within(edit).findByRole('button', { name: 'alex' }));
  await user.click(within(edit).getByRole('button', { name: /Review assignments/ }));
  return screen.getByRole('dialog', { name: 'Confirm new project' });
}

describe('Confirming a new project', () => {
  it('lists the manager first and keeps the other members in their source order', () => {
    const participants = [{ id: '1' }, { id: '2' }, { id: '3' }];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RoleReviewModal
          serverID="123"
          platform="discord"
          members={participants}
          usernames={{ '1': 'alex', '2': 'sam', '3': 'taylor' }}
          roles={{ '1': roles[1], '2': roles[0], '3': roles[1] }}
          onBack={vi.fn()}
          onComplete={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const team = screen.getByRole('region', { name: 'Project team' });
    const [first, second, third] = within(team).getAllByRole('listitem');
    expect(within(first).getByText('sam')).toBeVisible();
    expect(within(first).getByText('Manager')).toBeVisible();
    expect(within(second).getByText('alex')).toBeVisible();
    expect(within(third).getByText('taylor')).toBeVisible();
    expect(participants.map(({ id }) => id)).toEqual(['1', '2', '3']);
  });

  it.each(['discord', 'telegram'] as const)(
    'reviews the %s project and keeps assignments when going back',
    async (platform) => {
      const { save, projectName, onClose, invalidate } = renderProjectSetup(platform);
      const user = userEvent.setup();
      const review = await reviewAssignments(user);
      expect(within(review).getByRole('heading', { name: projectName })).toBeVisible();
      const isDiscord = platform === 'discord';
      expect(
        within(review).getByText(isDiscord ? 'Discord server' : 'Telegram group'),
      ).toBeVisible();
      const team = within(review).getByRole('region', { name: 'Project team' });
      expect(within(team).getByText('1 member')).toBeVisible();
      expect(within(team).getByText('alex')).toBeVisible();
      expect(within(team).getByText('Manager')).toBeVisible();
      expect(save).not.toHaveBeenCalled();

      await user.click(within(review).getByRole('button', { name: /Back to edit/ }));
      const edit = screen.getByRole('dialog', { name: 'Confirm member roles' });
      expect(within(edit).getByPlaceholderText('Enter username')).toHaveValue('alex');
      expect(within(edit).getByRole('combobox', { name: 'Role for Chat Alex' })).toHaveValue(
        'manager',
      );
      const reviewButton = within(edit).getByRole('button', { name: /Review assignments/ });
      expect(reviewButton).toBeEnabled();
      await user.click(reviewButton);
      await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog', { name: 'Confirm member roles' })).toBeVisible();

      await user.click(screen.getByRole('button', { name: /Review assignments/ }));
      await user.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.getByRole('dialog', { name: 'Confirm member roles' })).toBeVisible();
      await user.click(screen.getByRole('button', { name: /Review assignments/ }));
      expect(save).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Add project' }));
      expect(save).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/\/api\/7\/projects$/),
        { members: [{ user_name: 'alex', messaging_account_id: '101', role: 1 }] },
        {
          headers: { Authorization: 'Bearer project-test-session' },
          params: { name: projectName, platform, server_id: '123' },
        },
      );
      expect(onClose).toHaveBeenCalledOnce();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.projects });
    },
  );

  it('locks the dialog while saving and allows retry after an error', async () => {
    const { save, onClose } = renderProjectSetup('discord');
    let rejectSave!: (error: Error) => void;
    save.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject;
        }),
    );

    const user = userEvent.setup();
    const review = await reviewAssignments(user);
    const add = within(review).getByRole('button', { name: 'Add project' });
    act(() => {
      fireEvent.click(add);
      fireEvent.click(add);
    });
    expect(save).toHaveBeenCalledOnce();
    expect(within(review).getByRole('button', { name: 'Adding project…' })).toBeDisabled();
    expect(within(review).getByRole('button', { name: /Back to edit/ })).toBeDisabled();
    expect(within(review).getByRole('button', { name: 'Close' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(review).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => rejectSave(new Error('The server could not create the project.')));
    expect(within(review).getByRole('alert')).toHaveTextContent(
      'The server could not create the project.',
    );
    expect(within(review).getByText('alex')).toBeVisible();
    await user.click(within(review).getByRole('button', { name: 'Add project' }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the assignment confirmation when adding to an existing project', async () => {
    const { save, onConfirm, onClose } = renderProjectSetup('discord', true);
    const user = userEvent.setup();
    const edit = screen.getByRole('dialog', { name: 'Select project members' });
    await user.click(within(edit).getByRole('checkbox', { name: 'Add Chat Alex' }));
    await user.type(within(edit).getByPlaceholderText('Enter username'), 'al');
    await user.click(await within(edit).findByRole('button', { name: 'alex' }));
    await user.click(within(edit).getByRole('button', { name: /Review assignments/ }));
    const review = screen.getByRole('dialog', { name: 'Review member assignments' });
    await user.click(within(review).getByRole('button', { name: /Send invitations/ }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(
      members,
      { '101': { id: 0, name: 'member' } },
      { '101': 'alex' },
    );
    expect(onClose).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });
});
