import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/services/mock';
import { useSessionStore } from '@/stores/sessionStore';
import { renderApp } from '@/test/renderApp';
import type { Session } from '@/types';

describe('account management', () => {
  it('signs up a new user and signs them in', async () => {
    renderApp('/register');
    await userEvent.type(await screen.findByLabelText('Name'), 'Lan Pham');
    await userEvent.type(screen.getByLabelText('Password'), 'Uniflow#2026');
    await userEvent.type(screen.getByLabelText('Retype password'), 'Uniflow#2026');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findAllByText('Lan Pham')).not.toHaveLength(0);
    const created = db.members.find((m) => m.name === 'Lan Pham')!;
    expect(db.passwords[created.id]).toBe('Uniflow#2026');
  });

  it('rejects a short password and a taken name at sign-up', async () => {
    renderApp('/register');
    await userEvent.type(await screen.findByLabelText('Name'), 'Minh Tam');
    await userEvent.type(screen.getByLabelText('Password'), 'short');
    await userEvent.type(screen.getByLabelText('Retype password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8/);

    await userEvent.type(screen.getByLabelText('Password'), '-longer');
    await userEvent.type(screen.getByLabelText('Retype password'), '-longer');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  });

  it('refuses a wrong password at log in', async () => {
    renderApp('/login');
    const password = await screen.findByLabelText('Password');
    await userEvent.clear(password);
    await userEvent.type(password, 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not correct');
  });

  it('renames the account and updates the session', async () => {
    renderApp('/account', 'member');
    const name = await screen.findByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Tuan Anh Doan');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument();
    expect(useSessionStore.getState().session?.member.name).toBe('Tuan Anh Doan');
    expect(db.members.find((m) => m.id === 'u_anh')?.initials).toBe('AD');
  });

  it('changes the password only with the current one', async () => {
    renderApp('/account', 'member');
    await userEvent.type(await screen.findByLabelText('Current password'), 'nope');
    await userEvent.type(screen.getByLabelText('New password'), 'Fresh-pass-1');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Fresh-pass-1');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('current password is not correct');

    const current = screen.getByLabelText('Current password');
    await userEvent.clear(current);
    await userEvent.type(current, 'demo-password');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText(/Password changed/)).toBeInTheDocument();
    expect(db.passwords.u_anh).toBe('Fresh-pass-1');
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

  beforeEach(() => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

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
      expect.stringMatching(/\/api\/auth\/users\/42$/),
      expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ password }) }),
    );
  });

  it.each([
    {
      status: 409,
      body: { detail: 'Cannot delete account while tasks are still assigned to this user.' },
      message: 'Your account could not be deleted because tasks are still assigned to you.',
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
    'keeps the session and displays the error for a $status response',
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
