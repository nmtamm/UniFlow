import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';
import { renderApp } from '@/test/renderApp';
import type { Session } from '@/types';

beforeEach(({ onTestFinished }) => {
  // Keep media and network mocks active while React flushes effects during cleanup.
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });
});

describe('account management', () => {
  it('shows the username without a role in the sign-in toast and projectless sidebar', async () => {
    const user = userEvent.setup();
    const member = { id: 8, name: 'tuananh', fullName: 'Tuan Anh', initials: 'TA' };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ user: member })),
    );
    renderApp('/login');
    await user.type(await screen.findByLabelText('Username'), member.name);
    await user.type(screen.getByLabelText('Password'), 'test-password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Signed in as tuananh.')).toBeInTheDocument();
    const accountLink = await screen.findByTitle('Account settings');
    expect(accountLink).toHaveTextContent(member.name);
    expect(within(accountLink).queryByText(/^(Member|Manager)$/)).not.toBeInTheDocument();
  });

  it('reports a missing username before a missing password at log in', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderApp('/login');
    const username = await screen.findByLabelText('Username');
    const submit = screen.getByRole('button', { name: 'Log in' });

    await user.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Username cannot be empty.');
    await user.type(username, '   ');
    await user.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Username cannot be empty.');
    await user.type(username, 'alice');
    await user.click(submit);
    expect(await screen.findByText('Password cannot be empty.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a wrong password at log in', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json({ detail: 'Username or password is incorrect.' }, { status: 401 }),
        ),
    );
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText('Username'), 'tuananh');
    const password = await screen.findByLabelText('Password');
    await userEvent.clear(password);
    await userEvent.type(password, 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Username or password is incorrect.',
    );
  });

  it.each(['member', 'manager'] as const)(
    'shows the profile ID without a role badge for %s',
    async (role) => {
      renderApp('/account', role);
      const copyId = await screen.findByTitle('Copy user ID');
      expect(copyId).toBeEnabled();
      expect(copyId).toHaveTextContent(String(useSessionStore.getState().session!.member.id));
      const profile = within(copyId.closest<HTMLElement>('.account-identity')!);
      expect(profile.queryByText(/^(Member|Manager)$/)).not.toBeInTheDocument();
    },
  );

  it('disables saving a blank full name while keeping Cancel available', async () => {
    const user = userEvent.setup();
    renderApp('/account', 'member');
    const name = await screen.findByLabelText('Full name');
    const save = screen.getByRole('button', { name: 'Save changes' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    await user.clear(name);
    expect(save).toBeDisabled();
    expect(cancel).toBeEnabled();
    await user.type(name, '   ');
    expect(save).toBeDisabled();
    await user.type(name, 'Nguyen Van An');
    expect(save).toBeEnabled();
    await user.click(cancel);
    expect(save).toBeDisabled();
  });

  it('renames the account and updates the session', async () => {
    const updatedMember = {
      id: 8,
      name: 'tuananh',
      fullName: 'Tuan Anh Doan',
      initials: 'TD',
      avatarColor: '#3366cc',
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(updatedMember));
    vi.stubGlobal('fetch', fetchMock);
    renderApp('/account', 'member');
    const name = await screen.findByLabelText('Full name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Tuan Anh Doan');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument();
    expect(useSessionStore.getState().session?.member.fullName).toBe('Tuan Anh Doan');
    expect(useSessionStore.getState().session?.member.initials).toBe('TD');
  });

  it('shows one new password requirement at a time before optional guidance', async () => {
    renderApp('/account', 'member');
    const input = await screen.findByLabelText('New password');
    expect(input).toHaveAccessibleDescription(/Required: Use at least 15 characters/);
    expect(screen.queryByText(/Suggestions · optional/)).not.toBeInTheDocument();

    const enter = (value: string) => fireEvent.change(input, { target: { value } });
    enter('short');
    expect(input).toHaveAccessibleDescription(/Required:/);
    fireEvent.blur(input);
    expect(input).toHaveAccessibleDescription('Password must be at least 15 characters long.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    enter('a'.repeat(15));
    expect(input).toHaveAccessibleDescription(/Pattern warning · optional:/);
    enter('cedar moon velvet river');
    expect(input).toHaveAccessibleDescription(/Suggestion · optional:/);
    expect(input).not.toHaveAttribute('aria-invalid');
    enter('a'.repeat(73));
    expect(input).toHaveAccessibleDescription('Password must not exceed 72 UTF-8 bytes.');
    expect(input).not.toHaveAccessibleDescription(/optional/);
  });

  it('changes the password only with the current one', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ detail: 'Your current password is not correct.' }, { status: 401 }),
      )
      .mockResolvedValueOnce(Response.json({ success: true }));
    vi.stubGlobal('fetch', fetchMock);
    renderApp('/account', 'member');
    await userEvent.type(await screen.findByLabelText('Current password'), 'nope');
    await userEvent.type(screen.getByLabelText('New password'), 'Fresh-password-15');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Fresh-password-15');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('current password is not correct');

    const current = screen.getByLabelText('Current password');
    await userEvent.clear(current);
    await userEvent.type(current, 'demo-password');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText(/Password changed/)).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(/Required:/);
  });
});

describe('account deletion', () => {
  const session: Session = {
    role: 'member',
    member: {
      id: 42,
      name: 'Tuan Anh',
      fullName: 'Tuan Anh',
      initials: 'TA',
      avatarColor: '#3366cc',
    },
  };
  const password = 'test-password';

  async function fillDeleteConfirmation() {
    const user = userEvent.setup();
    renderApp('/account', session);
    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete your account?' });
    const confirm = within(dialog).getByRole('button', { name: 'Delete permanently' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/to confirm/), session.member.name);
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Password'), password);
    expect(confirm).toBeEnabled();
    return { user, dialog, confirm };
  }

  it('deletes the account and shows the confirmation toast on the login page', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { user, confirm } = await fillDeleteConfirmation();
    await user.click(confirm);

    expect(
      await screen.findByRole('heading', { name: 'Welcome back to UniFlow' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Your account was deleted.')).toBeInTheDocument();
    expect(useSessionStore.getState().session).toBeNull();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/users\/42$/),
      expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ password }) }),
    );
  });

  it('explains the membership rule and lists all projects blocking deletion', async () => {
    const detail =
      'Your account could not be deleted because you still belong to these projects: ' +
      'Project A, Project B. Ask each project manager to remove you, then come back here and try again.';
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({ detail }, { status: 409 })),
    );
    const { user, dialog, confirm } = await fillDeleteConfirmation();
    expect(dialog).toHaveTextContent(
      'Your account can only be deleted when you no longer belong to any projects.',
    );
    await user.click(confirm);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(detail);
    expect(useSessionStore.getState().session).toEqual(session);
  });

  it.each([
    {
      status: 409,
      body: { detail: 'Another conflict prevented account deletion.' },
      message: 'Another conflict prevented account deletion.',
    },
    {
      status: 401,
      body: { detail: 'Password is incorrect.' },
      message: 'Password is incorrect.',
    },
    {
      status: 404,
      body: { detail: 'User not found.' },
      message: 'User not found.',
    },
    {
      status: 200,
      body: { success: false },
      message: 'The server could not confirm that your account was deleted.',
    },
  ])(
    'keeps the session and displays "$message" for a $status response',
    async ({ status, body, message }) => {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status })),
      );
      const { user, dialog, confirm } = await fillDeleteConfirmation();
      await user.click(confirm);

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
      expect(useSessionStore.getState().session).toEqual(session);
      expect(screen.queryByText('Your account was deleted.')).not.toBeInTheDocument();
    },
  );

  it('keeps the dialog open and sends a single request while deletion is pending', async () => {
    let respond!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(response);
    vi.stubGlobal('fetch', fetchMock);
    const { user, dialog } = await fillDeleteConfirmation();
    const form = dialog.querySelector('form')!;

    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(await within(dialog).findByRole('button', { name: 'Deleting…' })).toBeDisabled();
    const close = within(dialog).getByRole('button', { name: 'Close' });
    expect(close).toBeDisabled();
    await user.keyboard('{Escape}');
    fireEvent.mouseDown(dialog.parentElement!);
    expect(dialog).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    respond(Response.json({ detail: 'Password is incorrect.' }, { status: 401 }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Password is incorrect.');
    expect(close).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(dialog).not.toBeInTheDocument();
  });
});
