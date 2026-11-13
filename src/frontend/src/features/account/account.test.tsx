import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { db } from '@/services/mock';
import { useSessionStore } from '@/stores/sessionStore';
import { renderApp } from '@/test/renderApp';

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

  it('deletes the account after typing the name and password', async () => {
    renderApp('/account', 'member');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    const confirm = screen.getByRole('button', { name: 'Delete permanently' });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/to confirm/), 'Tuan Anh');
    await userEvent.type(screen.getByLabelText('Password'), 'demo-password');
    await userEvent.click(confirm);
    expect(
      await screen.findByRole('heading', { name: 'Welcome back to UniFlow' }),
    ).toBeInTheDocument();
    expect(db.members.some((m) => m.id === 'u_anh')).toBe(false);
    expect(useSessionStore.getState().session).toBeNull();
  });
});
