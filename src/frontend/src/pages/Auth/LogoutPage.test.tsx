import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';
import { LogoutPage } from './LogoutPage';

function renderLogout(state?: { name: string; role: string; project: string }) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/logout', state }]}>
      <Routes>
        <Route path="/logout" element={<LogoutPage />} />
        <Route path="/login" element={<div>Login destination</div>} />
        <Route path="/register" element={<div>Register destination</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LogoutPage', () => {
  afterEach(() => {
    useSessionStore.getState().signOut();
  });

  it('signs out an active session on mount and renders the caller workspace state', () => {
    useSessionStore.getState().signIn({
      role: 'manager',
      member: {
        id: 7,
        name: 'Alex',
        fullName: 'Alex Nguyen',
        initials: 'AN',
        avatarColor: '#123456',
      },
    });

    renderLogout({ name: 'Alex Nguyen', role: 'Manager', project: 'CS300_Project' });

    expect(useSessionStore.getState().session).toBeNull();
    expect(screen.getByRole('heading', { name: 'You have been logged out' })).toBeVisible();
    expect(screen.getByText('Alex Nguyen (Manager)')).toBeVisible();
    expect(screen.getByText('CS300_Project')).toBeVisible();
  });

  it('falls back to generic copy and navigates to login and register', async () => {
    const user = userEvent.setup();
    renderLogout();

    expect(screen.getByText('Your workspace session has been saved and secured.')).toBeVisible();
    expect(screen.getByText('—')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(screen.getByText('Login destination')).toBeVisible();
  });

  it('navigates to register when clicking Register new account', async () => {
    const user = userEvent.setup();
    renderLogout();

    await user.click(screen.getByRole('button', { name: 'Register new account' }));
    expect(screen.getByText('Register destination')).toBeVisible();
  });
});
