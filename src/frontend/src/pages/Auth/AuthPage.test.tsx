import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';

const navigateMock = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('@/features/auth', () => ({
  AuthMascotStage: ({ mode, mood }: { mode: string; mood: string }) => (
    <div data-testid="mascot" data-mode={mode} data-mood={mood} />
  ),
  LoginForm: () => (
    <form>
      <input id="username" type="text" aria-label="Username" />
      <input id="password" type="password" aria-label="Password" />
      <input id="password-visible" type="text" aria-label="Visible password" />
    </form>
  ),
  RegisterForm: () => <div data-testid="register-form">Register form</div>,
}));

import { AuthPage } from './AuthPage';

afterEach(() => {
  useSessionStore.setState({ session: null });
  navigateMock.mockReset();
});

describe('AuthPage', () => {
  it('renders login mode, tracks mascot mood on focus/blur, and navigates back when signed in', async () => {
    useSessionStore.getState().setSession({
      role: 'member',
      token: 'tok',
      member: { id: 1, name: 'Alex', fullName: 'Alex', initials: 'A', avatarColor: '' },
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuthPage mode="login" />
      </MemoryRouter>,
    );

    expect(screen.getByText('Welcome back to UniFlow')).toBeVisible();
    const mascot = screen.getByTestId('mascot');
    expect(mascot).toHaveAttribute('data-mood', 'idle');

    await user.click(screen.getByLabelText('Username'));
    expect(mascot).toHaveAttribute('data-mood', 'typing');

    await user.click(screen.getByLabelText('Password'));
    expect(mascot).toHaveAttribute('data-mood', 'password_hidden');

    await user.click(screen.getByLabelText('Visible password'));
    expect(mascot).toHaveAttribute('data-mood', 'password_visible');

    fireEvent.blur(screen.getByLabelText('Visible password'), { relatedTarget: null });
    expect(mascot).toHaveAttribute('data-mood', 'idle');

    await user.click(screen.getByRole('button', { name: 'Back to workspace' }));
    expect(navigateMock).toHaveBeenCalledWith('/dashboard');
  });

  it('renders register mode without back button when signed out', () => {
    render(
      <MemoryRouter>
        <AuthPage mode="register" />
      </MemoryRouter>,
    );
    expect(screen.getByText('Create your UniFlow account')).toBeVisible();
    expect(screen.getByTestId('register-form')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Back to workspace' })).toBeNull();
  });
});
