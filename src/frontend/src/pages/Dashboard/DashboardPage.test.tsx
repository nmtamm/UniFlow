import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRole = {
  isManager: true,
  member: { id: 7, name: 'Alex', fullName: 'Alex Nguyen', initials: 'AN', avatarColor: '' },
};
const telegramGroupMock = vi.fn();
const checkProjectExistenceMock = vi.fn();
const clearTempTelegramGroupsMock = vi.fn();

vi.mock('@/hooks/useRole', () => ({
  useRole: () => mockRole,
}));

vi.mock('@/hooks/useProjectScope', () => ({
  useProjectScope: () => ({ label: 'UniFlow' }),
}));

vi.mock('@/components/layout', () => ({
  Topbar: ({
    title,
    subtitle,
    badge,
  }: {
    title: string;
    subtitle?: string;
    badge?: { text: string };
  }) => (
    <header>
      <h1>{title}</h1>
      <div>{subtitle}</div>
      <div>{badge?.text}</div>
    </header>
  ),
}));

vi.mock('@/features/calendar', () => ({
  DashboardCalendar: () => <div data-testid="calendar">Calendar</div>,
}));

vi.mock('@/features/projects/ServerModal', () => ({
  ServerModal: ({ onClose, onSelect }: { onClose: () => void; onSelect: () => void }) => (
    <div data-testid="server-modal">
      <button type="button" onClick={onSelect}>
        Select server
      </button>
      <button type="button" onClick={onClose}>
        Close server
      </button>
    </div>
  ),
}));

vi.mock('@/features/projects/DiscordRoleModal', () => ({
  DiscordRoleModal: ({
    serverId,
    serverName,
    onClose,
  }: {
    serverId: string;
    serverName: string;
    onClose: () => void;
  }) => (
    <div data-testid="discord-role-modal">
      {serverId}:{serverName}
      <button type="button" onClick={onClose}>
        Close discord
      </button>
    </div>
  ),
}));

vi.mock('@/features/projects/TelegramRoleModal', () => ({
  TelegramRoleModal: ({
    serverId,
    serverName,
    onClose,
  }: {
    serverId: string;
    serverName: string;
    onClose: () => void;
  }) => (
    <div data-testid="telegram-role-modal">
      {serverId}:{serverName}
      <button type="button" onClick={onClose}>
        Close telegram
      </button>
    </div>
  ),
}));

vi.mock('@/services/api/projects', () => ({
  telegramGroup: (...args: unknown[]) => telegramGroupMock(...args),
  checkProjectExistence: (...args: unknown[]) => checkProjectExistenceMock(...args),
  clearTempTelegramGroups: (...args: unknown[]) => clearTempTelegramGroupsMock(...args),
}));

import { DashboardPage } from './DashboardPage';

beforeEach(() => {
  mockRole.isManager = true;
  mockRole.member = {
    id: 7,
    name: 'Alex',
    fullName: 'Alex Nguyen',
    initials: 'AN',
    avatarColor: '',
  };
  sessionStorage.clear();
  window.history.replaceState({}, '', '/dashboard');
  telegramGroupMock.mockReset();
  checkProjectExistenceMock.mockReset();
  clearTempTelegramGroupsMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DashboardPage', () => {
  it('throws when member id is missing', () => {
    mockRole.member = { ...mockRole.member, id: 0 };
    expect(() => render(<DashboardPage />)).toThrow('User ID is not available in session');
  });

  it('renders a minimal dashboard topbar with calendar for both manager and member roles', () => {
    const { rerender } = render(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    expect(screen.getByTestId('calendar')).toBeVisible();
    expect(screen.queryByText(/Manager view/i)).not.toBeInTheDocument();

    mockRole.isManager = false;
    rerender(<DashboardPage />);
    expect(screen.getByTestId('calendar')).toBeVisible();
    expect(screen.queryByText(/Member view/i)).not.toBeInTheDocument();
  });

  it('opens DiscordRoleModal from add_bot query params and cleans URL', async () => {
    sessionStorage.setItem('serverName', 'UniFlow Guild');
    window.history.replaceState({}, '', '/dashboard?add_bot=success&server_id=srv-123');
    const user = userEvent.setup();

    render(<DashboardPage />);
    expect(await screen.findByTestId('discord-role-modal')).toHaveTextContent(
      'srv-123:UniFlow Guild',
    );
    expect(window.location.search).toBe('');

    await user.click(screen.getByRole('button', { name: 'Close discord' }));
    expect(screen.queryByTestId('discord-role-modal')).toBeNull();
  });

  it('opens ServerModal from discord_callback=success query param', async () => {
    window.history.replaceState({}, '', '/dashboard?discord_callback=success');
    const user = userEvent.setup();

    render(<DashboardPage />);
    expect(await screen.findByTestId('server-modal')).toBeVisible();
    expect(window.location.search).toBe('');

    await user.click(screen.getByRole('button', { name: 'Select server' }));
    expect(screen.queryByTestId('server-modal')).toBeNull();
  });

  it('loads Telegram group from sessionStorage and opens TelegramRoleModal when new', async () => {
    sessionStorage.setItem('telegram_token_payload', 'tg-token');
    telegramGroupMock.mockResolvedValueOnce({
      chat_id: 'chat-9',
      chat_name: 'Core Team',
      members: [],
    });
    checkProjectExistenceMock.mockResolvedValueOnce(false);

    render(<DashboardPage />);
    expect(await screen.findByTestId('telegram-role-modal')).toHaveTextContent('chat-9:Core Team');
    expect(sessionStorage.getItem('telegram_token_payload')).toBeNull();
  });

  it('alerts and clears temporary group if Telegram project already exists', async () => {
    sessionStorage.setItem('telegram_token_payload', 'tg-token');
    telegramGroupMock.mockResolvedValueOnce({
      chat_id: 'chat-9',
      chat_name: 'Core Team',
      members: [],
    });
    checkProjectExistenceMock.mockResolvedValueOnce(true);
    clearTempTelegramGroupsMock.mockResolvedValueOnce(undefined);
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    render(<DashboardPage />);
    await waitFor(() => expect(clearTempTelegramGroupsMock).toHaveBeenCalledWith('chat-9'));
    expect(alertSpy).toHaveBeenCalled();
    expect(screen.queryByTestId('telegram-role-modal')).toBeNull();
  });
});
