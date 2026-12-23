import { avatarColorFor } from '@/utils/account';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { useSessionStore } from '@/stores/sessionStore';
import { RegisterForm } from './RegisterForm';

const user = {
  id: 75,
  name: 'Alice',
  fullName: 'Alice Bob',
  initials: 'AB',
};
const password = '  café password  ';

function renderRegistration() {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<RegisterForm />} />
          <Route path="/dashboard" element={<h1>Workspace</h1>} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

function fillForm(username = 'Alice', nextPassword = password) {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: '  Alice Bob  ' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: nextPassword } });
  fireEvent.change(screen.getByLabelText('Retype password'), { target: { value: nextPassword } });
}

describe('registration flow', () => {
  beforeEach(() => useSessionStore.getState().signOut());
  afterEach(() => vi.unstubAllGlobals());

  function hintFor(label: string) {
    const id = screen.getByLabelText(label).getAttribute('aria-describedby')!;
    return document.getElementById(id)!;
  }

  it.each([
    ['Username', 'abcd', 'Username must be at least 5 characters long.'],
    ['Full name', 'Alice', 'Full name must be at least 8 characters long.'],
    ['Password', 'short', 'Password must be at least 15 characters long.'],
    ['Retype password', '', 'Enter your password again.'],
  ])(
    'marks, describes and focuses the invalid %s field on submit',
    async (label, value, message) => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal('fetch', fetchMock);
      renderRegistration();
      fillForm();
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value } });
      await userEvent.click(screen.getByRole('button', { name: 'Register' }));
      expect(input).toHaveFocus();
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAccessibleDescription(message);
      expect(input).toHaveAccessibleErrorMessage(message);
      expect(hintFor(label)).toHaveTextContent(message);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['Username', 'This username is already taken.'],
    ['Full name', 'Full name can only contain Latin letters, spaces, apostrophes or hyphens.'],
    ['Password', 'Password must not exceed 72 UTF-8 bytes.'],
  ])('links a backend error to %s and moves focus there', async (label, message) => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({ detail: message }, { status: 400 })),
    );
    renderRegistration();
    fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    const input = screen.getByLabelText(label);
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleErrorMessage(message);
    expect(input).toHaveAccessibleDescription(message);
    expect(
      screen.getByLabelText(label === 'Username' ? 'Full name' : 'Username'),
    ).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('shows one password note at a time and replaces requirements with suggestions', () => {
    renderRegistration();
    expect(hintFor('Password')).toHaveTextContent('Required: Use at least 15 characters');
    expect(screen.queryByText('Upper and lower case letters')).not.toBeInTheDocument();
    expect(screen.queryByText('A number')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'cedar moon velvet river' },
    });
    expect(hintFor('Password')).toHaveTextContent('Suggestion · optional:');
    expect(hintFor('Password')).not.toHaveTextContent('Required:');
  });

  it('waits for blur on incomplete input but immediately rewards a correction', () => {
    renderRegistration();
    const username = screen.getByLabelText('Username');
    fireEvent.change(username, { target: { value: 'Ali' } });
    expect(username).not.toHaveAttribute('aria-invalid', 'true');
    expect(hintFor('Username')).toHaveTextContent('Required:');
    fireEvent.blur(username);
    expect(username).toHaveAttribute('aria-invalid', 'true');
    expect(hintFor('Username')).toHaveAttribute('role', 'alert');
    fireEvent.change(username, { target: { value: 'Alice' } });
    expect(username).not.toHaveAttribute('aria-invalid', 'true');
    expect(hintFor('Username')).toHaveTextContent('Suggestion · optional:');
  });

  it('warns immediately on forbidden characters and focuses the first invalid field on submit', async () => {
    renderRegistration();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'a@' } });
    expect(hintFor('Username')).toHaveTextContent('can only contain Latin letters');
    expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true');
    fillForm();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Alice123' } });
    expect(hintFor('Full name')).toHaveTextContent('Full name can only contain');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByLabelText('Full name')).toHaveFocus();
  });

  it('keeps pattern warnings optional and permits registering a policy-valid password', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ user, token: 'token' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderRegistration();
    fillForm('Alice', 'a'.repeat(15));
    expect(hintFor('Password')).toHaveTextContent('Pattern warning · optional:');
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('heading', { name: 'Workspace' })).toBeInTheDocument();
  });

  it('creates the account, stores the session and opens the workspace', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ user, token: 'signed-session' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderRegistration();
    fillForm('  Alice  ', password.normalize('NFD'));
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('heading', { name: 'Workspace' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/api\/auth\/register$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ username: 'Alice', password, full_name: 'Alice Bob' }),
      }),
    );
    expect(useSessionStore.getState().session).toMatchObject({
      member: { ...user, avatarColor: avatarColorFor(user.name) },
      token: 'signed-session',
    });
  });

  it('clears a duplicate error when the username changes and succeeds on retry', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ detail: 'This username is already taken.' }, { status: 400 }),
      )
      .mockResolvedValueOnce(
        Response.json({ user: { ...user, name: 'alice' }, token: 'token' }, { status: 201 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    renderRegistration();
    fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This username is already taken.');
    expect(useSessionStore.getState().session).toBeNull();
    await userEvent.click(screen.getByLabelText('Full name'));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Alice Moon' } });
    expect(screen.getByRole('alert')).toHaveTextContent('This username is already taken.');
    expect(screen.getByLabelText('Full name')).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('heading', { name: 'Workspace' })).toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string).username).toBe('alice');
  });

  it('validates the current fields before making a request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    renderRegistration();
    fillForm('abcd');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Username must be at least 5');
    fillForm('Alice', 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Password must be at least 15');
    fillForm();
    fireEvent.change(screen.getByLabelText('Retype password'), {
      target: { value: 'different password' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows a rate-limit error and lets the user retry', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { detail: 'Too many registration requests. Please try again later.' },
          { status: 429, headers: { 'Retry-After': '60' } },
        ),
      )
      .mockResolvedValueOnce(Response.json({ user, token: 'token' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    renderRegistration();
    fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many registration requests.');
    expect(screen.getByRole('alert')).toHaveFocus();
    for (const label of ['Username', 'Full name', 'Password', 'Retype password']) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute('aria-invalid', 'true');
    }
    expect(screen.getByRole('button', { name: 'Register' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('heading', { name: 'Workspace' })).toBeInTheDocument();
  });

  it('disables submission while pending and restores it after a network failure', async () => {
    let reject!: (reason: Error) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockReturnValue(
        new Promise((_resolve, rejectPromise) => {
          reject = rejectPromise;
        }),
      ),
    );
    renderRegistration();
    fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('button', { name: 'Registering…' })).toBeDisabled();
    for (const label of ['Username', 'Full name', 'Password', 'Retype password']) {
      expect(screen.getByLabelText(label)).toBeDisabled();
    }
    await act(async () => reject(new Error('Connection lost.')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost.');
    expect(screen.getByRole('alert')).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register' })).toBeEnabled());
  });
});
