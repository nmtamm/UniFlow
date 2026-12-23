import { avatarColorFor } from '@/utils/account';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisterInput } from './dto/auth.dto';
import { register, updateProfile, login, resetPassword, changePassword } from './auth';
import { request } from './client';

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  request: vi.fn(),
}));

describe('registration username validation', () => {
  beforeEach(() => vi.mocked(request).mockReset());

  it.each([undefined, null, '', '   ', 'ab', 'x'.repeat(25), 'alice.bob'])(
    'blocks invalid usernames before sending a request: %s',
    async (username) => {
      const input = { username, full_name: 'Alice Bob', password: 'long-password123' };
      await expect(register(input as RegisterInput)).rejects.toMatchObject({ status: 400 });
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('rejects a payload without username with the shared message', async () => {
    await expect(
      register({ full_name: 'Alice Bob', password: 'long-password123' } as RegisterInput),
    ).rejects.toThrow('Username cannot be empty.');
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects a legacy name-only payload', async () => {
    const input = { name: 'Alice_09-test', full_name: 'Alice Bob', password: 'long-password123' };
    await expect(register(input as unknown as RegisterInput)).rejects.toThrow(
      'Username cannot be empty.',
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('sends the trimmed username and displays duplicate errors from the backend', async () => {
    vi.mocked(request).mockRejectedValueOnce(new Error('This username is already taken.'));
    await expect(
      register({
        username: '  Alice_09-test  ',
        full_name: 'Alice Bob',
        password: 'long-password123',
      }),
    ).rejects.toThrow('This username is already taken.');
    expect(request).toHaveBeenCalledWith('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'Alice_09-test',
        password: 'long-password123',
        full_name: 'Alice Bob',
      }),
    });
  });
});

describe('full-name validation at the API boundary', () => {
  beforeEach(() => vi.mocked(request).mockReset());

  it.each([
    undefined,
    null,
    '',
    '   ',
    'NguyenA',
    'A'.repeat(51),
    'Nguyen123',
    'Nguyen\nAn',
    '\tNguyen An',
  ])('blocks invalid full names for both operations: %s', async (full_name) => {
    await expect(
      register({ username: 'alice', password: 'long-password123', full_name } as RegisterInput),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      updateProfile({ id: 1, full_name } as Parameters<typeof updateProfile>[0]),
    ).rejects.toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });

  it('sends NFC-normalized and trimmed names for both operations', async () => {
    const full_name = '  Nguyễn Chánh Chương  '.normalize('NFD');
    const user = {
      id: 1,
      name: 'alice',
      fullName: 'Nguyễn Chánh Chương',
      initials: 'NC',
    };
    vi.mocked(request).mockResolvedValueOnce({ user }).mockResolvedValueOnce(user);
    const registered = await register({ username: 'alice', password: 'long-password123', full_name });
    expect(registered.member).toEqual({ ...user, avatarColor: avatarColorFor(user.name) });
    const updated = await updateProfile({ id: 1, full_name });
    expect(updated).toEqual({ ...user, avatarColor: avatarColorFor(user.name) });
    for (const call of vi.mocked(request).mock.calls) {
      expect(JSON.parse(call[1]!.body as string).full_name).toBe('Nguyễn Chánh Chương');
    }
    vi.mocked(request).mockResolvedValueOnce({ user });
    const loggedIn = await login({ username: 'alice', password: 'long-password123' });
    expect(loggedIn.member).toEqual({ ...user, avatarColor: avatarColorFor(user.name) });
  });
});

describe('password validation at the API boundary', () => {
  beforeEach(() => vi.mocked(request).mockReset());

  it.each([
    undefined,
    null,
    '',
    'a'.repeat(14),
    'a'.repeat(73),
    '😀'.repeat(19),
    'long password\ntext',
  ])('blocks invalid new passwords on register, change and reset: %s', async (password) => {
    await expect(
      register({ username: 'alice', full_name: 'Alice Bob', password } as RegisterInput),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      resetPassword({ username: 'alice', new_password: password } as Parameters<
        typeof resetPassword
      >[0]),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      changePassword({
        userId: 1,
        currentPassword: 'legacy-pass',
        newPassword: password,
      } as Parameters<typeof changePassword>[0]),
    ).rejects.toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });

  it('normalizes every password operation without trimming spaces', async () => {
    const raw = '  café password  '.normalize('NFD');
    const expected = '  café password  ';
    const user = {
      id: 1,
      name: 'alice',
      fullName: 'Alice Bob',
      initials: 'AB',
      avatarColor: '#4361EE',
    };
    vi.mocked(request)
      .mockResolvedValueOnce({ user })
      .mockResolvedValueOnce({ user })
      .mockResolvedValueOnce({ message: 'Reset' })
      .mockResolvedValueOnce({ success: true });
    await register({ username: 'alice', full_name: 'Alice Bob', password: raw });
    await login({ username: 'alice', password: raw });
    await resetPassword({ username: 'alice', new_password: raw });
    await changePassword({ userId: 1, currentPassword: 'old-pass', newPassword: raw });
    const bodies = vi.mocked(request).mock.calls.map((call) => JSON.parse(call[1]!.body as string));
    expect(bodies[0].password).toBe(expected);
    expect(bodies[1].password).toBe(expected);
    expect(bodies[2].new_password).toBe(expected);
    expect(bodies[3].new_password).toBe(expected);
    expect(bodies[3].current_password).toBe('old-pass');
  });

  it('recognizes canonically equivalent current and new passwords', async () => {
    const password = 'café password long';
    await expect(
      changePassword({
        userId: 1,
        currentPassword: password,
        newPassword: password.normalize('NFD'),
      }),
    ).rejects.toThrow('New password must be different from current password.');
    expect(request).not.toHaveBeenCalled();
  });
});
