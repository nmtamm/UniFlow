import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { api } from '@/services/api';
import * as authApi from '@/services/api/auth';
import { AuthBrandPane } from './AuthBrandPane';
import { CheckUsernameModal } from './CheckUsernameModal';
import { ForgotPasswordModal } from './ForgotPasswordModal';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppProviders>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CheckUsernameModal & ForgotPasswordModal', () => {
  it('validates empty username and displays checkUsernameExist errors', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.spyOn(authApi, 'checkUsernameExist').mockRejectedValueOnce(new Error('Account not found'));

    renderWithProviders(<CheckUsernameModal open onClose={onClose} />);

    await user.type(screen.getByPlaceholderText('Enter your username'), '   ');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter your username.');

    await user.clear(screen.getByPlaceholderText('Enter your username'));
    await user.type(screen.getByPlaceholderText('Enter your username'), 'unknown_user');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Account not found');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('transitions from CheckUsernameModal to ForgotPasswordModal and resets password', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.spyOn(authApi, 'checkUsernameExist').mockResolvedValue(true);
    const resetSpy = vi
      .spyOn(api.auth, 'resetPassword')
      .mockResolvedValue({ message: 'Password reset!' });

    renderWithProviders(<CheckUsernameModal open onClose={onClose} />);

    await user.type(screen.getByPlaceholderText('Enter your username'), 'minhtam');
    await user.click(screen.getByRole('button', { name: 'Verify' }));

    expect(await screen.findByLabelText('New password')).toBeInTheDocument();

    await user.type(screen.getByLabelText('New password'), 'Valid-Password-15-Chars');
    await user.type(screen.getByLabelText('Confirm new password'), 'Valid-Password-15-Chars');
    await user.click(screen.getByRole('button', { name: 'Reset password' }));

    await waitFor(() =>
      expect(resetSpy).toHaveBeenCalledWith({
        username: 'minhtam',
        new_password: 'Valid-Password-15-Chars',
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('validates password policy, mismatch, and server errors in ForgotPasswordModal', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onComplete = vi.fn();
    vi.spyOn(api.auth, 'resetPassword').mockRejectedValueOnce(new Error('Server unavailable'));

    renderWithProviders(
      <ForgotPasswordModal open onClose={onClose} username="minhtam" onComplete={onComplete} />,
    );

    await user.type(screen.getByLabelText('New password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 15 characters/i);

    await user.clear(screen.getByLabelText('New password'));
    await user.type(screen.getByLabelText('New password'), 'Valid-Password-15-Chars');
    await user.type(screen.getByLabelText('Confirm new password'), 'Different-Password-15');
    expect(screen.getByText('Passwords do not match yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match.');

    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'Valid-Password-15-Chars');
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Server unavailable');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('AuthBrandPane', () => {
  it('renders product highlights and triggers demo sign-in for manager and member', async () => {
    const user = userEvent.setup();
    const demoSpy = vi.spyOn(api.auth, 'loginAsDemo').mockResolvedValue({
      role: 'manager',
      member: {
        id: 7,
        name: 'Minh Tam',
        fullName: 'Minh Tam',
        initials: 'MT',
        avatarColor: '#4361ee',
      },
      token: 'demo-token',
    });

    renderWithProviders(<AuthBrandPane />);

    expect(screen.getByText('UniFlow Workspace')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Manager (Minh Tam)' }));
    await waitFor(() => expect(demoSpy).toHaveBeenCalledWith('manager'));

    await user.click(screen.getByRole('button', { name: 'Member (Tuan Anh)' }));
    await waitFor(() => expect(demoSpy).toHaveBeenCalledWith('member'));
  });
});
